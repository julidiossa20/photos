import { createHash, randomUUID } from 'node:crypto';
import {
  copyFile,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
} from 'node:fs/promises';
import { join } from 'node:path';
import {
  type AndroidReleaseFields,
  type AndroidReleaseManifest,
  androidReleaseDownloadPath,
  androidReleaseFieldsSchema,
  androidReleaseManifestSchema,
} from '@photos/shared';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { hasCode } from '../storage/errors.js';
import { syncDirectory } from '../storage/volume.js';

export const maxApkBytes = 200 * 1024 ** 2;
/** Current plus previous release never exceed this size together. */
export const maxReleasesBytes = 300 * 1024 ** 2;
const staleLock = 15 * 60 * 1000;

const indexSchema = z.strictObject({
  current: androidReleaseManifestSchema,
  previous: androidReleaseManifestSchema.optional(),
});
type ReleaseIndex = z.infer<typeof indexSchema>;

export const apkName = (manifest: AndroidReleaseManifest) =>
  `${manifest.versionCode}.apk`;

/** `ANDROID_RELEASES_DIR`, or `<MEDIA_ROOT>/android-releases` by default. */
export function androidReleasesDirectory(config: {
  ANDROID_RELEASES_DIR?: string | undefined;
  MEDIA_ROOT?: string | undefined;
}) {
  return (
    config.ANDROID_RELEASES_DIR ??
    (config.MEDIA_ROOT
      ? join(config.MEDIA_ROOT, 'android-releases')
      : undefined)
  );
}

const invalid = (message: string) =>
  new HttpError(422, 'ANDROID_APK_INVALID', message);

async function syncFile(path: string) {
  const handle = await open(path, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Releases folder: `index.json` (current and previous manifests) and one
 * `<versionCode>.apk` per release. Every file is written under a temporary name,
 * synced and renamed; the index is replaced last, so clients never see a
 * manifest without its complete APK.
 */
export function androidReleases(directory: string) {
  async function prepare() {
    await mkdir(directory, { recursive: true, mode: 0o750 });
    const info = await lstat(directory);
    if (!info.isDirectory())
      throw new HttpError(
        503,
        'ANDROID_RELEASES_UNAVAILABLE',
        'La carpeta de versiones de Android no está disponible.',
      );
  }

  async function readIndex(): Promise<ReleaseIndex | undefined> {
    try {
      return indexSchema.parse(
        JSON.parse(await readFile(join(directory, 'index.json'), 'utf8')),
      );
    } catch (error) {
      if (hasCode(error, 'ENOENT')) return undefined;
      throw new HttpError(
        503,
        'ANDROID_RELEASES_UNAVAILABLE',
        'El registro de versiones de Android está dañado.',
      );
    }
  }

  async function writeIndex(index: ReleaseIndex | undefined) {
    const target = join(directory, 'index.json');
    if (!index) {
      await rm(target, { force: true });
    } else {
      const temporary = join(directory, `.index-${randomUUID()}.tmp`);
      const handle = await open(temporary, 'wx', 0o640);
      try {
        await handle.writeFile(`${JSON.stringify(index, null, 2)}\n`);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temporary, target);
    }
    await syncDirectory(directory);
  }

  /** Removes APKs and temporary files no longer referenced by the index. */
  async function prune(index: ReleaseIndex | undefined) {
    const keep = new Set(
      [index?.current, index?.previous]
        .filter((item) => item !== undefined)
        .map(apkName),
    );
    for (const name of await readdir(directory)) {
      if (name === 'index.json' || name === '.publish.lock' || keep.has(name))
        continue;
      if (/^\d+\.apk$/.test(name) || /^\.[a-z]+-[0-9a-f-]+\.tmp$/.test(name))
        await rm(join(directory, name), { force: true });
    }
  }

  async function exclusive<T>(work: () => Promise<T>) {
    await prepare();
    const lock = join(directory, '.publish.lock');
    try {
      await (await open(lock, 'wx', 0o640)).close();
    } catch (error) {
      if (!hasCode(error, 'EEXIST')) throw error;
      const info = await lstat(lock);
      if (Date.now() - info.mtimeMs < staleLock)
        throw new HttpError(
          409,
          'ANDROID_RELEASE_BUSY',
          'Ya se está publicando otra versión.',
        );
      await rm(lock, { force: true });
      await (await open(lock, 'wx', 0o640)).close();
    }
    try {
      return await work();
    } finally {
      await rm(lock, { force: true });
    }
  }

  async function inspectApk(path: string) {
    const handle = await open(path, 'r');
    try {
      const { size } = await handle.stat();
      if (size > maxApkBytes)
        throw new HttpError(
          413,
          'ANDROID_APK_TOO_LARGE',
          'El APK supera el límite de 200 MiB.',
        );
      const header = Buffer.alloc(4);
      await handle.read(header, 0, 4, 0);
      if (size < 22 || !header.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])))
        throw invalid('El archivo no es un APK (ZIP) válido.');
      const hash = createHash('sha256');
      for await (const block of handle.createReadStream({ autoClose: false }))
        hash.update(block);
      return { size, sha256: hash.digest('hex') };
    } finally {
      await handle.close();
    }
  }

  /**
   * Publishes an APK from `source`. With `move`, the source must already be a
   * temporary file inside the releases folder (HTTP uploads); otherwise it is
   * copied (command line).
   */
  async function publish(
    source: string,
    fields: AndroidReleaseFields,
    move = false,
  ) {
    const input = androidReleaseFieldsSchema.parse(fields);
    if (input.minSupportedVersionCode > input.versionCode)
      throw new HttpError(
        400,
        'INVALID_INPUT',
        'La versión mínima compatible no puede superar la nueva versión.',
      );
    return exclusive(async () => {
      const index = await readIndex();
      if (index && input.versionCode <= index.current.versionCode)
        throw new HttpError(
          409,
          'ANDROID_VERSION_NOT_NEWER',
          `La versión ${input.versionCode} debe ser mayor que la publicada (${index.current.versionCode}).`,
        );
      const temporary = move
        ? source
        : join(directory, `.apk-${randomUUID()}.tmp`);
      try {
        if (!move) await copyFile(source, temporary);
        await syncFile(temporary);
        const { size, sha256 } = await inspectApk(temporary);
        if (
          (input.sha256 && input.sha256 !== sha256) ||
          (input.sizeBytes && input.sizeBytes !== size)
        )
          throw new HttpError(
            422,
            'ANDROID_APK_MISMATCH',
            'El tamaño o la huella SHA-256 no coinciden con el archivo recibido.',
          );
        const manifest: AndroidReleaseManifest = {
          versionName: input.versionName,
          versionCode: input.versionCode,
          minSupportedVersionCode: input.minSupportedVersionCode,
          publishedAt: new Date().toISOString(),
          sizeBytes: size,
          sha256,
          downloadUrl: androidReleaseDownloadPath,
          releaseNotes: input.releaseNotes,
          minAndroidSdk: input.minAndroidSdk,
          ...(input.gitRevision
            ? { gitRevision: input.gitRevision.toLowerCase() }
            : {}),
          ...(input.signerSha256 ? { signerSha256: input.signerSha256 } : {}),
        };
        await rename(temporary, join(directory, apkName(manifest)));
        await syncDirectory(directory);
        const previous =
          index && index.current.sizeBytes + size <= maxReleasesBytes
            ? index.current
            : undefined;
        const next = { current: manifest, ...(previous ? { previous } : {}) };
        await writeIndex(next);
        await prune(next);
        return manifest;
      } finally {
        await rm(temporary, { force: true });
      }
    });
  }

  async function retirePrevious() {
    return exclusive(async () => {
      const index = await readIndex();
      if (!index?.previous) return false;
      const next = { current: index.current };
      await writeIndex(next);
      await prune(next);
      return true;
    });
  }

  async function current() {
    return (await readIndex())?.current;
  }

  async function prepareUpload() {
    await prepare();
    return directory;
  }

  const apkPath = (manifest: AndroidReleaseManifest) =>
    join(directory, apkName(manifest));

  return { current, publish, retirePrevious, prepareUpload, apkPath };
}

export type AndroidReleases = ReturnType<typeof androidReleases>;

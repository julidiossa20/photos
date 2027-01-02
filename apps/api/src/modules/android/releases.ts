import { randomUUID } from 'node:crypto';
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
  type AndroidReleaseList,
  type AndroidReleaseManifest,
  type AndroidReleaseValidation,
  type AndroidReleaseVerification,
  androidReleaseDownloadPath,
  androidReleaseManifestSchema,
} from '@photos/shared';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { ApkFormatError, inspectApk } from '../../lib/apk/index.js';
import { hasCode } from '../storage/errors.js';
import { syncDirectory } from '../storage/volume.js';
import {
  type DeclaredFields,
  type ReleaseExpectations,
  type ReleaseIdentityStore,
  evaluateRelease,
  type ReleasePolicy,
  unreadable,
} from './validation.js';

export const maxApkBytes = 200 * 1024 ** 2;
/** Current plus previous release never exceed this size together. */
export const maxReleasesBytes = 300 * 1024 ** 2;
export const defaultApplicationId = 'dev.julidiossa.photos';
const staleLock = 15 * 60 * 1000;
/** Uploads older than this in `.staging` belong to interrupted requests. */
export const staleStaging = 6 * 60 * 60 * 1000;
const stagingName = '.staging';

const indexSchema = z.strictObject({
  current: androidReleaseManifestSchema,
  previous: androidReleaseManifestSchema.optional(),
});
type ReleaseIndex = z.infer<typeof indexSchema>;

export const apkName = (manifest: AndroidReleaseManifest) =>
  `${manifest.versionCode}.apk`;

/**
 * `ANDROID_RELEASES_DIR`; outside production it falls back to
 * `<MEDIA_ROOT>/android-releases` for local development.
 */
export function androidReleasesDirectory(config: {
  ANDROID_RELEASES_DIR?: string | undefined;
  MEDIA_ROOT?: string | undefined;
  NODE_ENV?: string | undefined;
}) {
  if (config.ANDROID_RELEASES_DIR) return config.ANDROID_RELEASES_DIR;
  if (config.NODE_ENV === 'production' || !config.MEDIA_ROOT) return undefined;
  return join(config.MEDIA_ROOT, 'android-releases');
}

export function releasePolicy(
  config: {
    ANDROID_APP_ID?: string | undefined;
    ANDROID_SIGNER_SHA256?: readonly string[] | undefined;
  },
  identity?: ReleaseIdentityStore,
): ReleasePolicy {
  return {
    applicationId: config.ANDROID_APP_ID ?? defaultApplicationId,
    allowedSigners: config.ANDROID_SIGNER_SHA256 ?? [],
    maxBytes: maxApkBytes,
    ...(identity ? { identity } : {}),
  };
}

async function syncFile(path: string) {
  const handle = await open(path, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Releases folder: `index.json` (current and previous manifests), one
 * `<versionCode>.apk` per release and `.staging/` for uploads in progress.
 * An APK is verified in `.staging`, synced and renamed; the index is replaced
 * last, so clients never see a manifest without its complete, verified APK and
 * any failure leaves the previous state served.
 */
export function androidReleases(
  directory: string,
  policy: ReleasePolicy = releasePolicy({}),
) {
  const staging = join(directory, stagingName);

  async function prepare() {
    await mkdir(staging, { recursive: true, mode: 0o750 });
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

  async function lock(wait: 'fail' | 'skip') {
    await prepare();
    const path = join(directory, '.publish.lock');
    try {
      await (await open(path, 'wx', 0o640)).close();
    } catch (error) {
      if (!hasCode(error, 'EEXIST')) throw error;
      const info = await lstat(path);
      if (Date.now() - info.mtimeMs < staleLock) {
        if (wait === 'skip') return undefined;
        throw new HttpError(
          409,
          'ANDROID_RELEASE_BUSY',
          'Ya se está publicando otra versión.',
        );
      }
      await rm(path, { force: true });
      await (await open(path, 'wx', 0o640)).close();
    }
    return () => rm(path, { force: true });
  }

  async function exclusive<T>(work: () => Promise<T>) {
    const release = (await lock('fail')) as () => Promise<void>;
    try {
      return await work();
    } finally {
      await release();
    }
  }

  async function evaluate(
    path: string,
    declared: DeclaredFields,
    index: ReleaseIndex | undefined,
    expected: ReleaseExpectations = {},
  ) {
    const { size } = await lstat(path);
    const identity = await policy.identity?.read();
    const rejected = (message: string) => ({
      identity,
      verification: unreadable(message, size, policy.maxBytes),
      fields: undefined,
      validation: undefined,
    });
    if (size > policy.maxBytes)
      return rejected('No se analizó porque supera el tamaño máximo.');
    try {
      return {
        identity,
        ...evaluateRelease({
          inspection: await inspectApk(path),
          declared,
          ...(index ? { current: index.current } : {}),
          policy,
          ...(identity ? { identity } : {}),
          expected,
        }),
      };
    } catch (error) {
      if (!(error instanceof ApkFormatError)) throw error;
      return rejected(error.message);
    }
  }

  /** Dry run: every check the publication would apply, nothing is stored. */
  async function verify(
    path: string,
    declared: DeclaredFields = {},
  ): Promise<AndroidReleaseVerification> {
    return (await evaluate(path, declared, await readIndex())).verification;
  }

  /**
   * Publishes an APK from `source` after verifying it. With `move`, the source
   * must already be inside `.staging` (HTTP uploads); otherwise it is copied
   * (command line). Rejections carry one issue per failed check.
   */
  async function publish(
    source: string,
    declared: DeclaredFields = {},
    move = false,
    origin: NonNullable<AndroidReleaseValidation['source']> = 'manual',
    expected: ReleaseExpectations = {},
  ) {
    return exclusive(async () => {
      const index = await readIndex();
      const staged = move ? source : join(staging, `${randomUUID()}.part`);
      try {
        if (!move) await copyFile(source, staged);
        await syncFile(staged);
        const { verification, fields, validation, identity } = await evaluate(
          staged,
          declared,
          index,
          expected,
        );
        if (!verification.ok || !fields || !validation) {
          const failed = verification.checks.filter(
            ({ status }) => status === 'error',
          );
          throw new HttpError(
            422,
            'ANDROID_APK_REJECTED',
            `El APK no supera la validación: ${failed.map(({ label }) => label).join(', ')}.`,
            failed.map(({ id, message }) => ({
              path: ['checks', id],
              message,
            })),
          );
        }
        const manifest: AndroidReleaseManifest = {
          applicationId: fields.applicationId,
          versionName: fields.versionName,
          versionCode: fields.versionCode,
          minSupportedVersionCode: fields.minSupportedVersionCode,
          publishedAt: new Date().toISOString(),
          sizeBytes: fields.sizeBytes,
          sha256: fields.sha256,
          downloadUrl: androidReleaseDownloadPath,
          releaseNotes: fields.releaseNotes,
          minAndroidSdk: fields.minAndroidSdk,
          ...(fields.gitRevision
            ? { gitRevision: fields.gitRevision.toLowerCase() }
            : {}),
          ...(fields.signerSha256 ? { signerSha256: fields.signerSha256 } : {}),
          validation: { ...validation, source: origin },
        };
        if (identity && !identity.signerSha256 && manifest.signerSha256)
          await policy.identity?.recordSigner(manifest.signerSha256);
        await rename(staged, join(directory, apkName(manifest)));
        await syncDirectory(directory);
        const previous =
          index &&
          index.current.sizeBytes + manifest.sizeBytes <= maxReleasesBytes
            ? index.current
            : undefined;
        const next = { current: manifest, ...(previous ? { previous } : {}) };
        await writeIndex(next);
        await prune(next);
        return manifest;
      } finally {
        await rm(staged, { force: true });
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

  /**
   * Removes interrupted uploads, temporary files and APKs no longer referenced.
   * Unreferenced files are left alone while a publication holds the lock.
   */
  async function cleanup(maxAge = staleStaging) {
    await prepare();
    let removed = 0;
    for (const name of await readdir(staging)) {
      const path = join(staging, name);
      const info = await lstat(path).catch(() => undefined);
      if (info && Date.now() - info.mtimeMs >= maxAge) {
        await rm(path, { recursive: true, force: true });
        removed += 1;
      }
    }
    const release = await lock('skip');
    if (!release) return { removed };
    try {
      const before = (await readdir(directory)).length;
      await prune(await readIndex());
      return { removed: removed + before - (await readdir(directory)).length };
    } finally {
      await release();
    }
  }

  async function current() {
    return (await readIndex())?.current;
  }

  async function list(): Promise<AndroidReleaseList> {
    const index = await readIndex();
    return index ?? {};
  }

  async function prepareUpload() {
    await prepare();
    return staging;
  }

  const apkPath = (manifest: AndroidReleaseManifest) =>
    join(directory, apkName(manifest));

  return {
    current,
    list,
    verify,
    publish,
    retirePrevious,
    cleanup,
    prepareUpload,
    apkPath,
    policy,
  };
}

export type AndroidReleases = ReturnType<typeof androidReleases>;

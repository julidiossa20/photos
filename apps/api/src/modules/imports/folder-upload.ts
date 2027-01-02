import { createHash } from 'node:crypto';
import { open, rename, rm, statfs } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Request } from 'express';
import formidable from 'formidable';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { hasCode } from '../storage/errors.js';
import {
  checkVolume,
  ensureDirectory,
  inspectDirectory,
  openRegularFile,
  type StorageSettings,
  syncDirectory,
} from '../storage/volume.js';
import {
  type TakeoutInput,
  takeoutLimits,
  validateTakeoutPath,
} from './takeout-input.js';

const maxFolderBytes = 16 * 1024 ** 3;
export const maxFolderRequestBytes =
  maxFolderBytes + takeoutLimits.entries * 4096;
const maxArchiveBytes = takeoutLimits.totalBytes;
const freeSpaceReserve = 128n * 1024n ** 2n;
const entrySchema = z.strictObject({
  path: z.string().max(1024),
  size: z.number().int().min(0).max(takeoutLimits.entryBytes),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
});
const spaceRequired = () =>
  new HttpError(
    507,
    'STORAGE_FULL',
    'El volumen no tiene espacio para guardar y procesar esta carpeta.',
  );
const invalidFolder = () =>
  new HttpError(
    422,
    'TAKEOUT_INVALID',
    'Elige una carpeta Takeout o Google Fotos con sus fotos, vídeos y JSON originales.',
  );

export async function receiveTakeoutArchives(
  req: Request,
  storage: StorageSettings,
  job: string,
  expected?: { index: number; size: number },
) {
  if (
    !req.is('multipart/form-data') ||
    (req.get('content-encoding') && req.get('content-encoding') !== 'identity')
  )
    throw new HttpError(
      415,
      'INVALID_CONTENT_TYPE',
      'Selecciona uno o varios ZIP de Takeout.',
    );
  const length = req.get('content-length');
  if (!length || !/^\d+$/.test(length))
    throw new HttpError(
      411,
      'LENGTH_REQUIRED',
      'El navegador debe declarar el tamaño de las partes.',
    );
  if (Number(length) > maxArchiveBytes)
    throw new HttpError(
      413,
      'TAKEOUT_TOO_LARGE',
      'Las partes superan el límite de 128 GiB.',
    );
  const device = await checkVolume(storage);
  const filesystem = await statfs(storage.root, { bigint: true });
  if (
    filesystem.bavail * filesystem.bsize <
    BigInt(length) * 2n + freeSpaceReserve
  )
    throw spaceRequired();
  const root = archivePath(storage, job);
  const directory = expected ? join(root, String(expected.index)) : root;
  await ensureDirectory(join(storage.root, 'imports'), device);
  await ensureDirectory(join(root, '..'), device);
  await ensureDirectory(root, device);
  await ensureDirectory(directory, device);
  try {
    const form = formidable({
      uploadDir: directory,
      maxFiles: expected ? 1 : takeoutLimits.parts,
      maxTotalFileSize: expected?.size ?? maxArchiveBytes,
      maxFileSize: expected?.size ?? takeoutLimits.entryBytes,
      maxFields: 0,
      allowEmptyFiles: false,
      minFileSize: 1,
      hashAlgorithm: 'sha256',
    });
    const [, files] = await form.parse(req).catch((error: unknown) => {
      req.resume();
      if (hasCode(error, 'ENOSPC') || hasCode(error, 'EDQUOT'))
        throw spaceRequired();
      if (
        error &&
        typeof error === 'object' &&
        'httpCode' in error &&
        error.httpCode === 413
      )
        throw new HttpError(
          413,
          'TAKEOUT_TOO_LARGE',
          'Una parte supera el límite de 2 GiB.',
        );
      throw new HttpError(
        422,
        'TAKEOUT_INVALID',
        'No se pudo recibir alguna parte ZIP.',
      );
    });
    const manifest = join(directory, 'parts.ndjson');
    const received = new Map<
      string,
      { hash: string; name: string; size: number }
    >();
    try {
      const existing = await openRegularFile(manifest, device);
      try {
        for await (const line of existing.handle.readLines()) {
          const entry = z
            .strictObject({
              hash: z.string().regex(/^[0-9a-f]{64}$/),
              name: z.string().regex(/^[0-9a-f]{64}\.zip$/),
              size: z.number().int().nonnegative(),
            })
            .parse(JSON.parse(line));
          received.set(entry.hash, entry);
        }
      } finally {
        await existing.handle.close();
      }
    } catch (error) {
      if (!hasCode(error, 'ENOENT')) throw error;
    }
    for (const [field, values] of Object.entries(files)) {
      if ((!expected && !field.startsWith('part:')) || values?.length !== 1)
        continue;
      const file = values[0];
      if (
        !file ||
        (expected && (field !== 'part:0' || file.size !== expected.size)) ||
        typeof file.hash !== 'string' ||
        !/\.zip$/i.test(file.originalFilename ?? '')
      )
        throw new HttpError(
          422,
          'TAKEOUT_INVALID',
          'Solo se admiten archivos ZIP de Google Takeout.',
        );
      const hash = file.hash;
      if (expected && received.size && !received.has(hash)) {
        await rm(file.filepath, { force: true });
        throw new HttpError(
          409,
          'IMPORT_PART_CHANGED',
          'La parte no coincide con la que ya se recibió. Conserva los ZIP originales y revisa la preparación.',
        );
      }
      if (!received.has(hash)) {
        const name = `${hash}.zip`;
        const staged = await openRegularFile(file.filepath, device, true);
        try {
          await staged.handle.sync();
        } finally {
          await staged.handle.close();
        }
        await rename(file.filepath, join(directory, name));
        received.set(hash, { hash, name, size: file.size });
      } else {
        await rm(file.filepath, { force: true });
      }
    }
    if (!received.size)
      throw new HttpError(
        422,
        'TAKEOUT_INVALID',
        'No se recibió ninguna parte ZIP.',
      );
    const partial = await open(join(directory, 'parts.partial'), 'wx', 0o600);
    try {
      for (const entry of received.values())
        await partial.writeFile(`${JSON.stringify(entry)}\n`);
      await partial.sync();
    } finally {
      await partial.close();
    }
    await rename(join(directory, 'parts.partial'), manifest);
    await syncDirectory(directory);
    return [...received.keys()];
  } catch (error) {
    await rm(join(directory, 'parts.partial'), { force: true }).catch(
      () => undefined,
    );
    if (hasCode(error, 'ENOSPC') || hasCode(error, 'EDQUOT'))
      throw spaceRequired();
    throw error;
  }
}

const folderPath = (storage: StorageSettings, job: string) =>
  join(storage.root, 'imports', z.uuid().parse(job));

const archivePath = (storage: StorageSettings, job: string) =>
  join(storage.root, 'imports', z.uuid().parse(job), 'archives');

export async function receiveTakeoutFolder(
  req: Request,
  storage: StorageSettings,
  job: string,
  batch = { append: false, more: false, previous: 0 },
) {
  if (
    !req.is('multipart/form-data') ||
    (req.get('content-encoding') && req.get('content-encoding') !== 'identity')
  )
    throw new HttpError(
      415,
      'INVALID_CONTENT_TYPE',
      'Selecciona la carpeta desde el navegador.',
    );
  const length = req.get('content-length');
  if (!length || !/^\d+$/.test(length))
    throw new HttpError(
      411,
      'LENGTH_REQUIRED',
      'El navegador debe declarar el tamaño de la carpeta.',
    );
  if (Number(length) > maxFolderRequestBytes)
    throw new HttpError(
      413,
      'TAKEOUT_TOO_LARGE',
      'La carpeta supera el límite de 16 GiB para la importación web.',
    );
  const device = await checkVolume(storage);
  const filesystem = await statfs(storage.root, { bigint: true });
  if (
    filesystem.bavail * filesystem.bsize <
    BigInt(length) * 2n + freeSpaceReserve
  )
    throw spaceRequired();
  const directory = folderPath(storage, job);
  await ensureDirectory(join(storage.root, 'imports'), device);
  await ensureDirectory(directory, device);
  try {
    const form = formidable({
      uploadDir: directory,
      maxFiles: takeoutLimits.entries,
      maxTotalFileSize: maxFolderBytes - batch.previous,
      maxFileSize: Math.min(storage.maxBytes, takeoutLimits.entryBytes),
      maxFields: 0,
      allowEmptyFiles: true,
      minFileSize: 0,
      hashAlgorithm: 'sha256',
    });
    const [, files] = await form.parse(req).catch((error: unknown) => {
      req.resume();
      if (hasCode(error, 'ENOSPC') || hasCode(error, 'EDQUOT'))
        throw spaceRequired();
      if (
        error &&
        typeof error === 'object' &&
        'httpCode' in error &&
        error.httpCode === 413
      )
        throw new HttpError(
          413,
          'TAKEOUT_TOO_LARGE',
          'La carpeta o uno de sus archivos supera el límite de importación.',
        );
      throw invalidFolder();
    });
    const manifestPath = join(directory, 'files.partial');
    const manifest = await open(manifestPath, batch.append ? 'a' : 'wx', 0o600);
    try {
      let count = 0;
      for (const [field, values] of Object.entries(files)) {
        const file = values?.[0];
        if (
          !field.startsWith('file:') ||
          values?.length !== 1 ||
          !file ||
          typeof file.hash !== 'string'
        )
          throw invalidFolder();
        const path = (() => {
          try {
            const value = decodeURIComponent(field.slice(5));
            validateTakeoutPath(value);
            return value;
          } catch {
            throw invalidFolder();
          }
        })();
        const entry = entrySchema.parse({
          path,
          size: file.size,
          hash: file.hash,
          name: basename(file.filepath),
        });
        const staged = await openRegularFile(
          join(directory, entry.name),
          device,
          true,
        );
        try {
          await staged.handle.sync();
        } finally {
          await staged.handle.close();
        }
        await manifest.writeFile(`${JSON.stringify(entry)}\n`);
        count++;
      }
      if (!count) throw invalidFolder();
      await manifest.sync();
    } finally {
      await manifest.close();
    }
    if (!batch.more)
      await rename(manifestPath, join(directory, 'files.ndjson'));
    await syncDirectory(directory);
  } catch (error) {
    if (hasCode(error, 'ENOSPC') || hasCode(error, 'EDQUOT'))
      throw spaceRequired();
    throw error;
  }
}

export async function stagedTakeoutFolder(
  storage: StorageSettings,
  job: string,
) {
  const device = await checkVolume(storage);
  const directory = folderPath(storage, job);
  await inspectDirectory(join(storage.root, 'imports'), device);
  await inspectDirectory(directory, device);
  const manifest = join(directory, 'files.ndjson');
  const probe = await openRegularFile(manifest, device);
  await probe.handle.close();
  return async function* uploadedFiles(): AsyncGenerator<TakeoutInput> {
    const { handle } = await openRegularFile(manifest, device);
    try {
      let count = 0;
      for await (const line of handle.readLines()) {
        if (++count > takeoutLimits.entries || line.length > 8192)
          throw invalidFolder();
        const { name, ...entry } = entrySchema.parse(JSON.parse(line));
        validateTakeoutPath(entry.path);
        yield {
          ...entry,
          open: async () => {
            const file = await openRegularFile(join(directory, name), device);
            return file.handle.createReadStream();
          },
        };
      }
    } finally {
      await handle.close();
    }
  };
}

export async function stagedTakeoutArchives(
  storage: StorageSettings,
  job: string,
  expected?: { index: number; hash: string; size: number },
) {
  const device = await checkVolume(storage);
  const root = archivePath(storage, job);
  const directory = expected ? join(root, String(expected.index)) : root;
  await inspectDirectory(root, device);
  await inspectDirectory(directory, device);
  const manifest = await openRegularFile(
    join(directory, 'parts.ndjson'),
    device,
  );
  await manifest.handle.close();
  const parts: string[] = [];
  const probe = await openRegularFile(join(directory, 'parts.ndjson'), device);
  try {
    for await (const line of probe.handle.readLines()) {
      const entry = z
        .strictObject({
          hash: z.string().regex(/^[0-9a-f]{64}$/),
          name: z.string().regex(/^[0-9a-f]{64}\.zip$/),
          size: z.number().int().nonnegative(),
        })
        .parse(JSON.parse(line));
      if (parts.length >= takeoutLimits.parts)
        throw new HttpError(
          422,
          'TAKEOUT_INVALID',
          'La importación supera el número máximo de partes.',
        );
      const archive = await openRegularFile(
        join(directory, entry.name),
        device,
      );
      try {
        if (archive.size !== entry.size) throw invalidFolder();
        if (expected) {
          const hash = createHash('sha256');
          for await (const chunk of archive.handle.createReadStream({
            autoClose: false,
          }))
            hash.update(chunk);
          if (
            entry.hash !== expected.hash ||
            entry.size !== expected.size ||
            hash.digest('hex') !== expected.hash
          )
            throw invalidFolder();
        }
      } finally {
        await archive.handle.close();
      }
      parts.push(join(directory, entry.name));
    }
  } finally {
    await probe.handle.close();
  }
  if (!parts.length)
    throw new HttpError(
      409,
      'IMPORT_SOURCE_UNAVAILABLE',
      'No se conservó ninguna parte ZIP. Vuelve a seleccionarlas.',
    );
  return parts;
}

export async function discardTakeoutArchives(
  storage: StorageSettings,
  job: string,
) {
  const device = await checkVolume(storage);
  await inspectDirectory(join(storage.root, 'imports'), device);
  const directory = archivePath(storage, job);
  await rm(directory, { recursive: true, force: true });
  await inspectDirectory(join(storage.root, 'imports'), device);
}

export async function discardTakeoutFolder(
  storage: StorageSettings,
  job: string,
) {
  const device = await checkVolume(storage);
  await inspectDirectory(join(storage.root, 'imports'), device);
  const directory = folderPath(storage, job);
  await inspectDirectory(directory, device);
  await rm(directory, { recursive: true, force: true });
}

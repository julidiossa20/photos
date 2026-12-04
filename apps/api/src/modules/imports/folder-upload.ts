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
const maxRequestBytes = maxFolderBytes + takeoutLimits.entries * 4096;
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

const folderPath = (storage: StorageSettings, job: string) =>
  join(storage.root, 'imports', z.uuid().parse(job));

export async function receiveTakeoutFolder(
  req: Request,
  storage: StorageSettings,
  job: string,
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
  if (Number(length) > maxRequestBytes)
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
      maxTotalFileSize: maxFolderBytes,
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
    const manifest = await open(manifestPath, 'wx', 0o600);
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
    await rename(manifestPath, join(directory, 'files.ndjson'));
    await syncDirectory(directory);
  } catch (error) {
    await discardTakeoutFolder(storage, job).catch(() => undefined);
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

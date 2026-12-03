import { createReadStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Request } from 'express';
import formidable from 'formidable';
import { HttpError } from '../../common/errors.js';
import {
  type TakeoutInput,
  takeoutLimits,
  validateTakeoutPath,
} from './takeout-input.js';

const maxFolderBytes = 16 * 1024 ** 3;
const maxRequestBytes = maxFolderBytes + takeoutLimits.entries * 4096;
const invalidFolder = () =>
  new HttpError(
    422,
    'TAKEOUT_INVALID',
    'Elige una carpeta Takeout o Google Fotos con sus fotos, vídeos y JSON originales.',
  );

export async function receiveTakeoutFolder(req: Request, maxFileBytes: number) {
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
  const directory = await mkdtemp(join(tmpdir(), 'photos-takeout-'));
  const dispose = () => rm(directory, { recursive: true, force: true });
  try {
    const form = formidable({
      uploadDir: directory,
      maxFiles: takeoutLimits.entries,
      maxTotalFileSize: maxFolderBytes,
      maxFileSize: Math.min(maxFileBytes, takeoutLimits.entryBytes),
      maxFields: 0,
      allowEmptyFiles: true,
      minFileSize: 0,
      hashAlgorithm: 'sha256',
    });
    const [, files] = await form.parse(req).catch((error: unknown) => {
      req.resume();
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
    const entries: TakeoutInput[] = [];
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
      entries.push({
        path,
        size: file.size,
        hash: file.hash,
        open: async () => createReadStream(file.filepath),
      });
    }
    if (!entries.length) throw invalidFolder();
    return { entries, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}

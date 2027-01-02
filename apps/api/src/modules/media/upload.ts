import type { Readable } from 'node:stream';
import type { Request, RequestHandler } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { parseInput } from '../../middlewares/validation.js';
import { currentFamily, libraryOwner } from '../family/scope.js';
import { MetadataError } from '../metadata/extract.js';
import { StorageError } from '../storage/errors.js';
import { enforceSize, readLimits } from '../storage/upload-limits.js';
import type { StorageSettings } from '../storage/volume.js';
import { registerOriginal } from './catalog.js';

const name = z
  .string()
  .min(1)
  .max(255)
  .refine((value) => !/[/\\\0]/.test(value) && value !== '.' && value !== '..');
const size = z
  .string()
  .regex(/^[1-9]\d{0,15}$/)
  .transform(Number)
  .pipe(z.number().int().positive());

function fileName(req: Request) {
  const header = req.get('x-photos-filename');
  let decoded: string;
  try {
    decoded = decodeURIComponent(header ?? '');
  } catch {
    throw new HttpError(400, 'INVALID_INPUT', 'Revisa el nombre del archivo.');
  }
  return parseInput(name, decoded);
}

export function uploadError(error: unknown): never {
  if (error instanceof StorageError) {
    if (error.code === 'MEDIA_TOO_LARGE')
      throw new HttpError(413, error.code, error.message);
    if (error.code === 'INVALID_MEDIA')
      throw new HttpError(
        422,
        error.code,
        'El archivo no se pudo leer. Comprueba que sea un JPEG, PNG o vídeo MP4 completo.',
      );
    if (error.code === 'STORAGE_FULL')
      throw new HttpError(507, error.code, error.message);
    throw new HttpError(
      503,
      error.code,
      'El servidor no pudo preparar el archivo. Comprueba el volumen multimedia e inténtalo otra vez.',
    );
  }
  if (error instanceof MetadataError) {
    if (error.code === 'INVALID_ORIGINAL')
      throw new HttpError(422, error.code, error.message);
    throw new HttpError(
      503,
      error.code,
      'No se pudieron leer los metadatos. Comprueba que la API tenga ExifTool y FFprobe disponibles.',
    );
  }
  throw error;
}

/**
 * Legacy `/media/upload` ingestion for a file that is already on the server,
 * with the same limits, idempotency key and response body.
 */
export async function ingestMediaUpload(
  db: DataSource,
  storage: StorageSettings,
  locals: Record<string, unknown>,
  upload: {
    idempotencyKey: string;
    originalName: string;
    input: Readable;
    expectedBytes: number;
    signal: AbortSignal;
  },
) {
  const originalName = parseInput(name, upload.originalName);
  enforceSize(upload.expectedBytes, (await readLimits(db)).media, 'El archivo');
  if (upload.expectedBytes > storage.maxBytes)
    throw new HttpError(
      413,
      'MEDIA_TOO_LARGE',
      'El archivo supera el límite de almacenamiento.',
    );
  try {
    const result = await registerOriginal(db, storage, {
      ownerId: libraryOwner(locals),
      sourceKey: `upload:${upload.idempotencyKey}`,
      originalName,
      input: upload.input,
      expectedBytes: upload.expectedBytes,
      signal: upload.signal,
    });
    return currentFamily()?.role === 'reader'
      ? { status: 202, body: { pending: true as const }, id: result.id }
      : { status: 201, body: result, id: result.id };
  } catch (error) {
    uploadError(error);
  }
}

export function uploadOriginal(
  db: DataSource,
  storage: StorageSettings,
): RequestHandler {
  let active = 0;
  return async (req, res) => {
    if (
      !req.is('application/octet-stream') ||
      (req.get('content-encoding') &&
        req.get('content-encoding') !== 'identity')
    )
      throw new HttpError(
        415,
        'INVALID_CONTENT_TYPE',
        'Envía los bytes del archivo sin compresión HTTP.',
      );
    const { folder: folders } = parseInput(
      z.strictObject({
        folder: z.union([z.uuid(), z.array(z.uuid()).max(50)]).optional(),
      }),
      req.query,
    );
    const suggestedFolders = [
      ...new Set(typeof folders === 'string' ? [folders] : (folders ?? [])),
    ];
    const originalName = fileName(req);
    const idempotencyKey = parseInput(z.uuid(), req.get('x-photos-upload-id'));
    const length = req.get('content-length');
    const expectedBytes = parseInput(size, req.get('x-photos-size') ?? length);
    if (length && Number(length) !== expectedBytes)
      throw new HttpError(
        400,
        'INVALID_INPUT',
        'El tamaño declarado es inconsistente.',
      );
    enforceSize(expectedBytes, (await readLimits(db)).media, 'El archivo');
    if (expectedBytes > storage.maxBytes)
      throw new HttpError(
        413,
        'MEDIA_TOO_LARGE',
        'El archivo supera el límite de almacenamiento.',
      );
    if (active >= 2) {
      res.set('Retry-After', '2');
      throw new HttpError(
        429,
        'UPLOAD_BUSY',
        'Hay dos cargas en curso. Espera unos segundos y vuelve a intentarlo.',
      );
    }

    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once('close', abort);
    active++;
    try {
      const result = await registerOriginal(db, storage, {
        ownerId: libraryOwner(res.locals),
        sourceKey: `upload:${idempotencyKey}`,
        originalName,
        suggestedFolders,
        input: req,
        expectedBytes,
        signal: controller.signal,
      });
      if (currentFamily()?.role === 'reader')
        res.status(202).json({ pending: true });
      else res.status(201).json(result);
    } catch (error) {
      if (!res.destroyed) uploadError(error);
    } finally {
      active--;
      res.off('close', abort);
    }
  };
}

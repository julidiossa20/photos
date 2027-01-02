import { uploadChunkBytes, uploadSessionInputSchema } from '@photos/shared';
import { type ErrorRequestHandler, Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput } from '../../middlewares/validation.js';
import type { AuthService } from '../auth/service.js';
import { authenticate } from '../auth/session-middleware.js';
import type { StorageSettings } from '../storage/volume.js';
import { OffsetConflict, uploadSessions } from './service.js';

const params = z.strictObject({ id: z.uuid() });
const offsetHeader = z
  .string()
  .regex(/^(0|[1-9]\d{0,15})$/)
  .transform(Number)
  .pipe(z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER));
const lengthHeader = z
  .string()
  .regex(/^[1-9]\d{0,15}$/)
  .transform(Number)
  .pipe(z.number().int().positive().max(uploadChunkBytes));

/**
 * Resumable uploads: a session per file, chunks written at the current offset,
 * and a final step that hands the file to the regular Photos or Documents intake.
 */
export function uploadRoutes(
  db: DataSource,
  scoped: DataSource,
  auth: AuthService,
  config: Config,
  storage?: StorageSettings,
) {
  const router = Router();
  router.use(secureTransport(config));
  router.use(authenticate(auth));
  const protectWebMutation = csrf(config);
  router.use((req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) && !req.get('authorization'))
      return protectWebMutation(req, res, next);
    next();
  });
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (!storage)
      throw new HttpError(
        503,
        'MEDIA_NOT_CONFIGURED',
        'El almacenamiento no está activado en este servidor.',
      );
    next();
  });
  if (!storage) return router;
  const sessions = uploadSessions(db, scoped, config, storage);

  router.post('/sessions', async (req, res) => {
    const input = parseInput(uploadSessionInputSchema, req.body);
    const { created, session } = await sessions.create(res.locals, input);
    res.status(created ? 201 : 200).json(session);
  });

  router.get('/sessions/:id', async (req, res) => {
    const { id } = parseInput(params, req.params);
    res.json(await sessions.get(res.locals, id));
  });

  router.put('/sessions/:id', async (req, res) => {
    const { id } = parseInput(params, req.params);
    if (
      !req.is('application/offset+octet-stream') ||
      (req.get('content-encoding') &&
        req.get('content-encoding') !== 'identity')
    )
      throw new HttpError(
        415,
        'INVALID_CONTENT_TYPE',
        'Envía el fragmento como application/offset+octet-stream sin compresión.',
      );
    const offset = parseInput(offsetHeader, req.get('upload-offset'));
    if (req.get('content-length') === undefined)
      throw new HttpError(
        411,
        'LENGTH_REQUIRED',
        'Indica Content-Length en cada fragmento.',
      );
    const declared = Number(req.get('content-length'));
    if (Number.isSafeInteger(declared) && declared > uploadChunkBytes)
      throw new HttpError(
        413,
        'UPLOAD_CHUNK_TOO_LARGE',
        `Cada fragmento admite como máximo ${uploadChunkBytes} bytes.`,
      );
    const length = parseInput(lengthHeader, req.get('content-length'));
    const next = await sessions.write(res.locals, id, offset, length, req);
    if (!res.destroyed)
      res.set('Upload-Offset', String(next)).json({ offset: next });
  });

  router.post('/sessions/:id/complete', async (req, res) => {
    const { id } = parseInput(params, req.params);
    const { accepted, completion } = await sessions.complete(
      res.locals,
      id,
      () => {
        res.set('Retry-After', '2');
        throw new HttpError(
          429,
          'UPLOAD_BUSY',
          'Hay dos cargas incorporándose. Espera unos segundos y vuelve a intentarlo.',
        );
      },
    );
    if (accepted) res.set('Retry-After', '2');
    res.status(accepted ? 202 : 200).json(completion);
  });

  router.delete('/sessions/:id', async (req, res) => {
    const { id } = parseInput(params, req.params);
    await sessions.cancel(res.locals, id);
    res.status(204).end();
  });

  router.use(((error, _req, res, next) => {
    if (error instanceof OffsetConflict && !res.headersSent) {
      res
        .set('Upload-Offset', String(error.offset))
        .status(409)
        .json({
          offset: error.offset,
          error: {
            code: error.code,
            message: error.message,
            requestId: res.locals.requestId,
          },
        });
      return;
    }
    next(error);
  }) as ErrorRequestHandler);
  return router;
}

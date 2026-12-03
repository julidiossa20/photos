import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput } from '../../middlewares/validation.js';
import type { AuthService } from '../auth/service.js';
import { authenticate, currentUser } from '../auth/session-middleware.js';
import { derivativeKinds, readDerivative } from '../processing/derivatives.js';
import { StorageError } from '../storage/errors.js';
import { openOriginal } from '../storage/originals.js';
import type { StorageSettings } from '../storage/volume.js';
import {
  findMedia,
  listMedia,
  mediaCursorSchema,
  publicMedia,
} from './catalog.js';
import { readByteRange } from './range.js';
import { uploadOriginal } from './upload.js';

const params = z.strictObject({ id: z.uuid() });
const empty = z.strictObject({});
const listQuery = z
  .strictObject({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    sortAt: z.iso.datetime().optional(),
    cursorId: z.uuid().optional(),
  })
  .refine((value) => Boolean(value.sortAt) === Boolean(value.cursorId));

export function mediaRoutes(
  db: DataSource,
  auth: AuthService,
  config: Config,
  storage: StorageSettings,
) {
  const router = Router();
  router.use(secureTransport(config), authenticate(auth), (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });

  router.get('/', async (req, res) => {
    const query = parseInput(listQuery, req.query);
    const cursor =
      query.sortAt && query.cursorId
        ? parseInput(mediaCursorSchema, {
            sortAt: query.sortAt,
            id: query.cursorId,
          })
        : undefined;
    res.json(
      await listMedia(db, currentUser(res.locals).id, query.limit, cursor),
    );
  });

  const protectWebUpload = csrf(config);
  router.post(
    '/upload',
    (req, res, next) => {
      if (req.get('authorization') === undefined)
        protectWebUpload(req, res, next);
      else next();
    },
    uploadOriginal(db, storage),
  );

  router.get('/:id', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    res.json(publicMedia(await findMedia(db, currentUser(res.locals).id, id)));
  });

  router.get('/:id/location', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    const item = await findMedia(db, currentUser(res.locals).id, id);
    const location = item.metadata.location;
    if (!location) {
      res.json(null);
      return;
    }
    const { latitude, longitude, altitude } = location;
    res.json({ latitude, longitude, altitude });
  });

  router.get('/:id/derivatives/:kind', async (req, res) => {
    const { id, kind } = parseInput(
      z.strictObject({ id: z.uuid(), kind: z.enum(derivativeKinds) }),
      req.params,
    );
    parseInput(empty, req.query);
    const owner = currentUser(res.locals).id;
    const media = await findMedia(db, owner, id);
    const unavailable = () =>
      new HttpError(
        404,
        'DERIVATIVE_NOT_AVAILABLE',
        'La vista previa todavía no está disponible.',
      );
    if (media.processing_status !== 'ready') throw unavailable();
    const derivative = await readDerivative(storage, owner, id, kind).catch(
      () => {
        throw unavailable();
      },
    );
    res
      .type('image/jpeg')
      .set('Content-Length', String(derivative.size))
      .set('X-Accel-Buffering', 'no');
    if (req.method === 'HEAD') {
      derivative.stream.destroy();
      res.end();
    } else {
      await pipeline(derivative.stream, res);
    }
  });

  router.get('/:id/original', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    const ownerId = currentUser(res.locals).id;
    const item = await findMedia(db, ownerId, id);
    const size = Number(item.size_bytes);
    const header = req.get('if-range') ? undefined : req.get('range');
    const range = header ? readByteRange(header, size) : null;
    if (header && !range) {
      res.set('Content-Range', `bytes */${size}`);
      throw new HttpError(
        416,
        'INVALID_RANGE',
        'El rango solicitado no está disponible.',
      );
    }

    const original = await openOriginal(
      storage,
      ownerId,
      item.sha256,
      range ?? undefined,
    ).catch((error: unknown) => {
      if (error instanceof StorageError && error.code === 'ORIGINAL_NOT_FOUND')
        throw new HttpError(
          404,
          'MEDIA_NOT_FOUND',
          'No se encontró el archivo.',
        );
      throw new HttpError(
        503,
        'MEDIA_UNAVAILABLE',
        'El almacenamiento no está disponible.',
      );
    });
    if (original.size !== size) {
      original.stream.destroy();
      throw new HttpError(
        503,
        'MEDIA_UNAVAILABLE',
        'El original no está disponible.',
      );
    }

    res
      .type(item.mime)
      .set('Accept-Ranges', 'bytes')
      .set('X-Accel-Buffering', 'no');
    if (range) {
      res
        .status(206)
        .set('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
      res.set('Content-Length', String(range.end - range.start + 1));
    } else {
      res.set('Content-Length', String(size));
    }
    if (req.method === 'HEAD') {
      original.stream.destroy();
      res.end();
    } else {
      await pipeline(original.stream, res);
    }
  });
  return router;
}

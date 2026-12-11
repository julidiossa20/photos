import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  mediaAreaSchema,
  mediaPeriodSchema,
  mediaSearchFields,
  mediaTimelineScopeSchema,
  mediaTimelineTimeSchema,
  mediaUpdateSchema,
  mediaViews,
  photoGroupInputSchema,
  photoRepresentativeSchema,
  reviewLimit,
  reviewUpdateSchema,
  validMediaSearchBounds,
} from '@photos/shared';
import { type Response, Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput } from '../../middlewares/validation.js';
import type { AuthService } from '../auth/service.js';
import { authenticate } from '../auth/session-middleware.js';
import {
  currentFamily,
  familyContext,
  libraryOwner,
  requireFamilyAdministrator,
} from '../family/scope.js';
import { importJobStatusSql } from '../imports/web-jobs.js';
import { derivativeKinds, readDerivative } from '../processing/derivatives.js';
import { StorageError } from '../storage/errors.js';
import { verifyOriginalBytes } from '../storage/integrity.js';
import { openOriginal } from '../storage/originals.js';
import { storageOverview } from '../storage/overview.js';
import type { StorageSettings } from '../storage/volume.js';
import {
  findMedia,
  listMedia,
  mediaCursorSchema,
  publicMedia,
} from './catalog.js';
import { editMedia, removeFromCatalog } from './manage.js';
import {
  mediaRequestLimit,
  mountMediaOrganization,
} from './organization-routes.js';
import {
  changePhotoRepresentative,
  createPhotoGroup,
  listPhotoGroups,
  removePhotoGroup,
} from './photo-groups.js';
import { listPhotoPlaces } from './places.js';
import { readByteRange } from './range.js';
import {
  nextReview,
  saveReviewPosition,
  summarizeReview,
  updateReview,
} from './review.js';
import { similarPhotos } from './similarity.js';
import { summarizeMediaTimeline } from './timeline.js';
import { uploadOriginal } from './upload.js';

const params = z.strictObject({ id: z.uuid() });
const empty = z.strictObject({});

async function sendMedia(stream: Readable, response: Response) {
  try {
    await pipeline(stream, response);
  } catch (error) {
    if (
      !response.destroyed ||
      !(error instanceof Error) ||
      !('code' in error) ||
      error.code !== 'ERR_STREAM_PREMATURE_CLOSE'
    )
      throw error;
  }
}
const listQuery = z
  .strictObject({
    ...mediaSearchFields,
    limit: z.coerce.number().int().min(1).max(100).default(50),
    sortAt: z.iso.datetime().optional(),
    cursorId: z.uuid().optional(),
    view: z.enum(mediaViews).default('library'),
    album: z.uuid().optional(),
    excludeAlbum: z.uuid().optional(),
    timeline: mediaTimelineScopeSchema.optional(),
    import: z.uuid().optional(),
    cursorPeriod: mediaPeriodSchema.optional(),
    cursorCapture: mediaTimelineTimeSchema.optional(),
    only: z
      .string()
      .max(reviewLimit * 37)
      .transform((value) => value.split(','))
      .pipe(z.array(z.uuid()).min(1).max(reviewLimit))
      .optional(),
  })
  .refine((value) => Boolean(value.sortAt) === Boolean(value.cursorId))
  .refine(validMediaSearchBounds)
  .refine(({ album, excludeAlbum }) => !(album && excludeAlbum))
  .refine(
    ({ review, need, view, album, excludeAlbum }) =>
      !(review || need) || (view === 'library' && !album && !excludeAlbum),
  )
  .refine(
    ({ timeline, cursorId, cursorPeriod }) =>
      Boolean(cursorPeriod) === (timeline === 'all' && Boolean(cursorId)),
  )
  .refine(
    ({ timeline, cursorId, cursorCapture }) =>
      (cursorCapture !== undefined) === Boolean(timeline && cursorId),
  )
  .refine(
    ({ timeline, view, album, excludeAlbum }) =>
      !timeline || (view === 'library' && !album && !excludeAlbum),
  );

export function mediaRoutes(
  db: DataSource,
  auth: AuthService,
  config: Config,
  storage: StorageSettings,
  familyDb?: DataSource,
  forceFamily = false,
) {
  const router = Router();
  router.use(secureTransport(config), authenticate(auth), (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  if (familyDb) router.use(familyContext(familyDb, { forceFamily }));
  const protectWebMutation = csrf(config);
  router.use((req, res, next) => {
    if (
      (req.method === 'POST' || req.method === 'PATCH') &&
      req.get('authorization') === undefined
    )
      protectWebMutation(req, res, next);
    else next();
  });

  router.get('/', async (req, res) => {
    const {
      limit,
      sortAt,
      cursorId,
      cursorPeriod,
      cursorCapture,
      view,
      album,
      excludeAlbum,
      timeline,
      only,
      import: importId,
      ...search
    } = parseInput(listQuery, req.query);
    const cursor =
      sortAt && cursorId
        ? parseInput(mediaCursorSchema, {
            sortAt,
            id: cursorId,
            period: cursorPeriod,
            captureTime: cursorCapture,
          })
        : undefined;
    res.json(
      await listMedia(
        db,
        libraryOwner(res.locals),
        limit,
        cursor,
        view,
        album,
        search,
        excludeAlbum,
        timeline,
        only,
        importId,
      ),
    );
  });

  router.post('/upload', uploadOriginal(db, storage));

  router.get('/timeline', async (req, res) => {
    parseInput(empty, req.query);
    res.json(await summarizeMediaTimeline(db, libraryOwner(res.locals)));
  });

  router.get('/places', async (req, res) => {
    const { area } = parseInput(
      z.strictObject({ area: mediaAreaSchema }),
      req.query,
    );
    res.json(await listPhotoPlaces(db, libraryOwner(res.locals), area));
  });

  router.get('/photo-groups', async (req, res) => {
    const { cursor } = parseInput(
      z.strictObject({ cursor: z.uuid().optional() }),
      req.query,
    );
    res.json(await listPhotoGroups(db, libraryOwner(res.locals), cursor));
  });

  router.post('/photo-groups', async (req, res) => {
    parseInput(empty, req.query);
    const data = parseInput(photoGroupInputSchema, req.body);
    await createPhotoGroup(db, libraryOwner(res.locals), data);
    res.status(204).end();
  });

  router.patch('/photo-groups/:id', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    const { representativeId } = parseInput(
      photoRepresentativeSchema,
      req.body,
    );
    await changePhotoRepresentative(
      db,
      libraryOwner(res.locals),
      id,
      representativeId,
    );
    res.status(204).end();
  });

  router.post('/photo-groups/:id/remove', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    parseInput(z.strictObject({ confirm: z.literal(id) }), req.body);
    await removePhotoGroup(db, libraryOwner(res.locals), id);
    res.status(204).end();
  });

  router.get('/storage', mediaRequestLimit(12), async (req, res) => {
    requireFamilyAdministrator();
    parseInput(empty, req.query);
    const request = new AbortController();
    const abort = () => request.abort();
    res.once('close', abort);
    try {
      const overview = await storageOverview(
        db,
        storage,
        libraryOwner(res.locals),
        request.signal,
      );
      if (!request.signal.aborted) res.json(overview);
    } finally {
      res.off('close', abort);
    }
  });

  const checkingOriginals = new Set<string>();
  router.post('/:id/integrity', mediaRequestLimit(12), async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    parseInput(empty, req.body ?? {});
    const owner = libraryOwner(res.locals);
    const item = await findMedia(db, owner, id);
    if (res.destroyed) return;
    if (checkingOriginals.has(owner))
      throw new HttpError(
        409,
        'INTEGRITY_BUSY',
        'Ya hay una comprobación en curso.',
      );
    checkingOriginals.add(owner);
    const request = new AbortController();
    const abort = () => request.abort();
    res.once('close', abort);
    try {
      const original = await openOriginal(storage, owner, item.sha256);
      const status = await verifyOriginalBytes(
        original,
        item.size_bytes,
        item.sha256,
        request.signal,
      );
      if (!request.signal.aborted) res.json({ status });
    } catch (failure) {
      if (request.signal.aborted) return;
      if (
        failure instanceof StorageError &&
        failure.code === 'ORIGINAL_NOT_FOUND'
      ) {
        res.json({ status: 'missing' });
        return;
      }
      throw new HttpError(
        503,
        'MEDIA_UNAVAILABLE',
        'No se pudo leer el almacenamiento.',
      );
    } finally {
      res.off('close', abort);
      checkingOriginals.delete(owner);
    }
  });

  router.get('/management', async (req, res) => {
    parseInput(empty, req.query);
    const owner = libraryOwner(res.locals);
    const [stats, jobs] = await Promise.all([
      db.query(
        currentFamily()?.role === 'administrator' || !currentFamily()
          ? 'SELECT count(*)::integer AS originals, COALESCE(sum(size_bytes), 0)::text AS bytes FROM media_objects WHERE owner_id = $1'
          : `SELECT count(*)::integer AS originals, COALESCE(sum(original.size_bytes), 0)::text AS bytes
              FROM media item JOIN media_objects original USING (owner_id, sha256) WHERE item.owner_id = $1`,
        [owner],
      ),
      db.query(
        `SELECT job.id, ${importJobStatusSql} AS status, job.updated_at AS "updatedAt",
          COALESCE((job.summary->>'media')::integer, 0) AS total,
          (SELECT count(*)::integer FROM import_entries entry
            WHERE entry.owner_id = $1 AND entry.job_id = job.id
              AND entry.status = 'finished' AND entry.entry_kind = 'media') AS completed
        FROM import_jobs job WHERE job.owner_id = $1 ORDER BY job.updated_at DESC, job.id DESC LIMIT 20`,
        [owner],
      ),
    ]);
    res.json({
      originals: stats[0]?.originals ?? 0,
      bytes: Number(stats[0]?.bytes ?? 0),
      jobs,
    });
  });

  mountMediaOrganization(router, db, storage);
  const reviewReads = mediaRequestLimit(60);
  const reviewWrites = mediaRequestLimit(60);
  router.get('/review/summary', mediaRequestLimit(60), async (req, res) => {
    parseInput(empty, req.query);
    res.json(await summarizeReview(db, libraryOwner(res.locals)));
  });
  router.get('/review/next', reviewReads, async (req, res) => {
    const { after } = parseInput(
      z.strictObject({ after: z.uuid().optional() }),
      req.query,
    );
    res.json(await nextReview(db, libraryOwner(res.locals), after));
  });
  router.patch('/review/resume', mediaRequestLimit(60), async (req, res) => {
    const { id } = parseInput(params, req.body);
    await saveReviewPosition(db, libraryOwner(res.locals), id);
    res.status(204).end();
  });
  router.post('/review/status', reviewWrites, async (req, res) => {
    const update = parseInput(reviewUpdateSchema, req.body);
    res.json(await updateReview(db, libraryOwner(res.locals), update));
  });

  router.get('/:id', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    res.json(publicMedia(await findMedia(db, libraryOwner(res.locals), id)));
  });

  router.get('/:id/albums', async (req, res) => {
    const { id } = parseInput(params, req.params);
    const { details } = parseInput(
      z.strictObject({ details: z.literal('1').optional() }),
      req.query,
    );
    const owner = libraryOwner(res.locals);
    await findMedia(db, owner, id);
    const rows: { id: string; name: string }[] = await db.query(
      `SELECT item.id, item.name FROM album_media member
       JOIN albums item ON item.id = member.album_id AND item.owner_id = member.owner_id
       WHERE member.owner_id = $1 AND member.media_id = $2 ORDER BY item.name, item.id`,
      [owner, id],
    );
    res.json(details ? rows : rows.map(({ id }) => id).sort());
  });

  const metadataWrites = mediaRequestLimit(60);
  router.patch(
    '/:id',
    (req, res, next) => {
      const changes = parseInput(mediaUpdateSchema, req.body);
      if (changes.trashed !== undefined) requireFamilyAdministrator();
      const metadataFields = [
        changes.title,
        changes.description,
        changes.captureDate,
        changes.capturedAt,
        changes.location,
        changes.tags,
      ];
      if (metadataFields.some((value) => value !== undefined)) {
        if (changes.revision === undefined)
          throw new HttpError(
            428,
            'METADATA_REVISION_REQUIRED',
            'Abre la versión actual del archivo antes de editar sus datos.',
          );
        return metadataWrites(req, res, next);
      }
      next();
    },
    async (req, res) => {
      const { id } = parseInput(params, req.params);
      parseInput(empty, req.query);
      const changes = parseInput(mediaUpdateSchema, req.body);
      res.json(
        await editMedia(db, storage, libraryOwner(res.locals), id, changes),
      );
    },
  );

  router.post('/:id/retry', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    const owner = libraryOwner(res.locals);
    await findMedia(db, owner, id);
    const rows: { count: number }[] = await db.query(
      `WITH updated AS (
      UPDATE processing_jobs SET status = 'pending', attempts = 0, available_at = now(),
        lease_token = NULL, lease_until = NULL
      WHERE owner_id = $1 AND media_id = $2 AND status IN ('failed', 'ready') RETURNING media_id
    ) SELECT count(*)::integer AS count FROM updated`,
      [owner, id],
    );
    if (!rows[0]?.count)
      throw new HttpError(
        409,
        'PROCESSING_BUSY',
        'El procesamiento ya está en espera.',
      );
    res.status(204).end();
  });

  router.get('/:id/location', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    const item = await findMedia(db, libraryOwner(res.locals), id);
    const location = item.metadata.location;
    if (!location) {
      res.json(null);
      return;
    }
    const { latitude, longitude, altitude } = location;
    res.json({ latitude, longitude, altitude });
  });

  router.get('/:id/similar', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    res.json(await similarPhotos(db, libraryOwner(res.locals), id));
  });

  router.post('/:id/purge', async (req, res) => {
    requireFamilyAdministrator();
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    parseInput(z.strictObject({ confirm: z.literal(id) }), req.body);
    await removeFromCatalog(db, libraryOwner(res.locals), id);
    res.status(204).end();
  });

  router.get('/:id/derivatives/:kind', async (req, res) => {
    const { id, kind } = parseInput(
      z.strictObject({ id: z.uuid(), kind: z.enum(derivativeKinds) }),
      req.params,
    );
    parseInput(empty, req.query);
    const owner = libraryOwner(res.locals);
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
      await sendMedia(derivative.stream, res);
    }
  });

  router.get('/:id/original', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    const ownerId = libraryOwner(res.locals);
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
      await sendMedia(original.stream, res);
    }
  });
  return router;
}

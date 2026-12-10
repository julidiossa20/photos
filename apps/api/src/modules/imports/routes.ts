import { Router } from 'express';
import type { DataSource, QueryRunner } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput, validateRoute } from '../../middlewares/validation.js';
import type { AuthService } from '../auth/service.js';
import { authenticate, currentUser } from '../auth/session-middleware.js';
import { StorageError } from '../storage/errors.js';
import type { StorageSettings } from '../storage/volume.js';
import {
  receiveTakeoutArchives,
  receiveTakeoutFolder,
  stagedTakeoutArchives,
} from './folder-upload.js';
import { listTakeoutInbox, resolveTakeoutSources } from './inbox.js';
import type { TakeoutPart } from './takeout-input.js';
import { inspectTakeout } from './takeout-inventory.js';
import {
  acquireWebImport,
  cancelWebImport,
  failWebImport,
  importNotFound,
  listWebImports,
  openWebImport,
  releaseWebImport,
  retryWebSource,
  runWebImport,
  takeoutSelection,
  webSourceParts,
} from './web-jobs.js';

const selection = z.strictObject({
  sources: takeoutSelection,
  albumIds: z.array(z.uuid()).max(20).optional(),
  tagIds: z.array(z.uuid()).max(50).optional(),
});
const jobParams = z.strictObject({ id: z.uuid() });

export function takeoutRoutes(
  db: DataSource,
  auth: AuthService,
  config: Config,
  storage?: StorageSettings,
) {
  const router = Router();
  const protectWeb = csrf(config);
  router.use(secureTransport(config), authenticate(auth), (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  const inboxFor = (email: string) =>
    storage && config.TAKEOUT_INBOX_OWNER === email.toLowerCase()
      ? config.TAKEOUT_INBOX
      : undefined;
  const disabledInbox = () =>
    new HttpError(
      403,
      'TAKEOUT_INBOX_DISABLED',
      'La bandeja de Takeout no está habilitada para esta cuenta.',
    );

  async function launch(
    owner: string,
    prepare: (
      runner: QueryRunner,
      volume: StorageSettings,
    ) => Promise<{
      id: string;
      parts: TakeoutPart[];
      kind: 'folder' | 'archive' | 'inbox';
      albumIds?: string[];
      tagIds?: string[];
    }>,
  ) {
    if (!storage)
      throw new HttpError(
        503,
        'MEDIA_NOT_CONFIGURED',
        'Activa el almacenamiento multimedia para importar.',
      );
    const runner = await acquireWebImport(db);
    try {
      const job = await prepare(runner, storage);
      runWebImport(
        db,
        runner,
        storage,
        owner,
        job.id,
        job.parts,
        job.kind,
        job.albumIds,
        job.tagIds,
      );
      return job.id;
    } catch (error) {
      await releaseWebImport(runner);
      if (error instanceof StorageError)
        throw new HttpError(
          error.code === 'STORAGE_FULL' ? 507 : 503,
          error.code,
          error.message,
        );
      throw error;
    }
  }

  router.get('/', async (req, res) => {
    validateRoute(req);
    const user = currentUser(res.locals);
    const root = inboxFor(user.email);
    const jobs = await listWebImports(db, user.id);
    const latest = jobs[0];
    const active = latest
      ? {
          status: latest.status === 'interrupted' ? 'failed' : latest.status,
          completed: latest.completed,
          total: latest.total,
        }
      : null;
    res.json({
      available: Boolean(root),
      storageReady: Boolean(storage),
      sources: root ? await listTakeoutInbox(root) : [],
      active,
      jobs,
    });
  });

  router.get('/:id/entries', async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    const { offset } = parseInput(
      z.strictObject({
        offset: z.coerce.number().int().min(0).max(50000).default(0),
      }),
      req.query,
    );
    const owner = currentUser(res.locals).id;
    const [job] = await db.query(
      'SELECT id FROM import_jobs WHERE owner_id = $1 AND id = $2 AND web_source IS NOT NULL',
      [owner, id],
    );
    if (!job) throw importNotFound();
    const rows = await db.query(
      `SELECT part, source_path AS path, status, entry_kind AS "entryKind",
         result, error_code AS "errorCode"
        FROM import_entries WHERE owner_id = $1 AND job_id = $2
        ORDER BY part, source_path OFFSET $3 LIMIT 101`,
      [owner, id, offset],
    );
    res.json({
      items: rows.slice(0, 100),
      nextOffset: rows.length > 100 ? offset + 100 : null,
    });
  });

  router.use((req, res, next) => {
    if (req.method === 'POST' && req.get('authorization') === undefined)
      protectWeb(req, res, next);
    else next();
  });
  router.post('/preview', async (req, res) => {
    validateRoute(req);
    const { sources } = parseInput(selection, req.body);
    const root = inboxFor(currentUser(res.locals).email);
    if (!root || !storage) throw disabledInbox();
    const runner = await acquireWebImport(db);
    try {
      const parts = await resolveTakeoutSources(root, sources);
      const report = await inspectTakeout(parts).catch(() => {
        throw new HttpError(
          422,
          'TAKEOUT_INVALID',
          'Revisa que la carpeta o el ZIP conserve la estructura original de Takeout.',
        );
      });
      res.json(report);
    } finally {
      await releaseWebImport(runner);
    }
  });
  router.post('/start', async (req, res) => {
    validateRoute(req);
    const { sources, albumIds, tagIds } = parseInput(selection, req.body);
    const user = currentUser(res.locals);
    const root = inboxFor(user.email);
    if (!root) throw disabledInbox();
    if (albumIds?.length) {
      const albums: { count: number }[] = await db.query(
        'SELECT count(*)::integer AS count FROM albums WHERE owner_id = $1 AND id = ANY($2::uuid[])',
        [user.id, albumIds],
      );
      if (albums[0]?.count !== new Set(albumIds).size)
        throw new HttpError(
          404,
          'ALBUM_NOT_FOUND',
          'Uno de los álbumes no existe.',
        );
    }
    if (tagIds?.length) {
      const tags: { count: number }[] = await db.query(
        'SELECT count(*)::integer AS count FROM media_tags WHERE owner_id = $1 AND id = ANY($2::uuid[])',
        [user.id, tagIds],
      );
      if (tags[0]?.count !== new Set(tagIds).size)
        throw new HttpError(
          404,
          'TAG_NOT_FOUND',
          'Una de las etiquetas no existe.',
        );
    }
    const id = await launch(user.id, async (runner) => {
      const source = { kind: 'inbox', sources, albumIds, tagIds } as const;
      const parts = await resolveTakeoutSources(root, sources);
      const [previous] = await runner.query(
        `SELECT id FROM import_jobs WHERE owner_id = $1 AND web_source = $2 AND status <> 'finished'
          ORDER BY updated_at DESC, id DESC LIMIT 1`,
        [user.id, source],
      );
      return {
        id: await openWebImport(runner, user.id, source, previous?.id),
        parts,
        kind: source.kind,
        albumIds,
        tagIds,
      };
    });
    res.status(202).json({ id });
  });
  router.post('/folder', async (req, res) => {
    validateRoute(req);
    const owner = currentUser(res.locals).id;
    const id = await launch(owner, async (runner, volume) => {
      const id = await openWebImport(runner, owner, { kind: 'folder' });
      try {
        await receiveTakeoutFolder(req, volume, id);
        return {
          id,
          parts: await webSourceParts(volume, id, { kind: 'folder' }),
          kind: 'folder',
        };
      } catch (error) {
        await failWebImport(runner, owner, id);
        throw error;
      }
    });
    res.status(202).json({ id });
  });
  router.post('/archive', async (req, res) => {
    validateRoute(req);
    const owner = currentUser(res.locals).id;
    const id = await launch(owner, async (runner, volume) => {
      const source = { kind: 'archive' } as const;
      const id = await openWebImport(runner, owner, source);
      try {
        await receiveTakeoutArchives(req, volume, id);
        return {
          id,
          parts: await stagedTakeoutArchives(volume, id),
          kind: source.kind,
        };
      } catch (error) {
        await failWebImport(runner, owner, id);
        throw error;
      }
    });
    res.status(202).json({ id });
  });
  router.post('/:id/retry', async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    parseInput(z.strictObject({}), req.query);
    const user = currentUser(res.locals);
    await launch(user.id, async (runner, volume) => {
      const source = await retryWebSource(runner, user.id, id);
      const parts = await webSourceParts(
        volume,
        id,
        source,
        inboxFor(user.email),
      );
      await openWebImport(runner, user.id, source, id);
      return {
        id,
        parts,
        kind: source.kind,
        albumIds: 'albumIds' in source ? source.albumIds : undefined,
        tagIds: 'tagIds' in source ? source.tagIds : undefined,
      };
    });
    res.status(202).json({ id });
  });
  router.post('/:id/cancel', async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    parseInput(z.strictObject({}), req.query);
    await cancelWebImport(db, currentUser(res.locals).id, id);
    res.status(204).end();
  });
  return router;
}

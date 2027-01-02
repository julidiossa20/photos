import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { DataSource, QueryRunner } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput, validateRoute } from '../../middlewares/validation.js';
import type { AuthService } from '../auth/service.js';
import { authenticate, currentUser } from '../auth/session-middleware.js';
import { currentFamily, familyContext, libraryOwner } from '../family/scope.js';
import { StorageError } from '../storage/errors.js';
import { enforceSize, readLimits } from '../storage/upload-limits.js';
import type { StorageSettings } from '../storage/volume.js';
import { analysisState, inspect, requestAnalysis } from './archive-analysis.js';
import { completePart, writeArchiveChunk } from './archive-chunk.js';
import {
  archiveManifest,
  beginArchivePreparation,
  checkPreparationBudget,
  pendingArchive,
  preparedArchivePaths,
  receivePreparedPart,
  saveArchivePreparation,
} from './archive-preparation.js';
import {
  discardTakeoutArchives,
  maxFolderRequestBytes,
  receiveTakeoutFolder,
} from './folder-upload.js';
import {
  importDestinationFields,
  resolveImportDestinations,
} from './import-destinations.js';
import { listTakeoutInbox, resolveTakeoutSources } from './inbox.js';
import type { TakeoutPart } from './takeout-input.js';

import {
  acquireWebImport,
  cancelWebImport,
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
});
const confirmInbox = selection.extend({
  revision: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  ...importDestinationFields,
});
const jobParams = z.strictObject({ id: z.uuid() });

export function takeoutRoutes(
  db: DataSource,
  auth: AuthService,
  config: Config,
  storage?: StorageSettings,
  familyDb?: DataSource,
) {
  const router = Router();
  const protectWeb = csrf(config);
  router.use(secureTransport(config), authenticate(auth), (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  if (familyDb) router.use(familyContext(familyDb));
  const inboxFor = (email: string) =>
    (!currentFamily() || currentFamily()?.role === 'administrator') &&
    storage &&
    config.TAKEOUT_INBOX_OWNER === email.toLowerCase()
      ? config.TAKEOUT_INBOX
      : undefined;
  const disabledInbox = () =>
    new HttpError(
      403,
      'TAKEOUT_INBOX_DISABLED',
      'La bandeja de Takeout no está habilitada para esta cuenta.',
    );

  async function withVolume<T>(
    operation: (runner: QueryRunner, volume: StorageSettings) => Promise<T>,
  ) {
    if (!storage)
      throw new HttpError(
        503,
        'MEDIA_NOT_CONFIGURED',
        'Activa el almacenamiento multimedia para importar.',
      );
    const runner = await acquireWebImport(db);
    try {
      return await operation(runner, storage);
    } catch (error) {
      if (error instanceof StorageError)
        throw new HttpError(
          error.code === 'STORAGE_FULL' ? 507 : 503,
          error.code,
          error.message,
        );
      throw error;
    } finally {
      await releaseWebImport(runner);
    }
  }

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
      groupAlbums?: Record<string, string>;
      revision?: string;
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
      runWebImport(db, runner, storage, owner, job.id, job.parts, job.kind, {
        albumIds: job.albumIds,
        tagIds: job.tagIds,
        groupAlbums: job.groupAlbums,
        revision: job.revision,
      });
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
    const jobs = await listWebImports(db, libraryOwner(res.locals));
    const preparations: {
      id: string;
      expiresAt: string;
      analysis?: 'queued' | 'checking' | 'ready' | 'failed';
      parts: {
        name: string;
        size: number;
        hash: string | null;
        folder?: true;
        chunks?: string[];
      }[];
    }[] = await db.query(
      `SELECT id, web_source->>'analysis' AS analysis, preparation_expires_at AS "expiresAt",
         jsonb_path_query_array(web_source, '$.preparation.parts[*]') AS parts
       FROM import_jobs
       WHERE owner_id = $1 AND preparation_expires_at > now() AND web_source->'preparation'->>'phase' = 'preparing'
       ORDER BY updated_at DESC LIMIT 20`,
      [libraryOwner(res.locals)],
    );
    const folders = await db.query(
      `SELECT id, CASE WHEN summary ? 'scanned' THEN summary ELSE NULL END AS preview,
         preparation_expires_at AS "expiresAt"
       FROM import_jobs WHERE owner_id = $1 AND web_source->>'staging' = 'true'
         ORDER BY updated_at DESC LIMIT 20`,
      [libraryOwner(res.locals)],
    );
    const latest = jobs[0];
    const active = latest
      ? {
          status: latest.status === 'interrupted' ? 'failed' : latest.status,
          completed: latest.completed,
          total: latest.mediaTotal,
        }
      : null;
    res.json({
      available: Boolean(root),
      storageReady: Boolean(storage),
      sources: root ? await listTakeoutInbox(root) : [],
      active,
      jobs,
      folders,
      preparations: preparations.map(({ parts, ...preparation }) => ({
        ...preparation,
        parts: parts.map(({ name, size, hash, chunks, folder }) => ({
          folder,
          name,
          size,
          received: completePart({ hash, size, chunks }),
          uploaded: completePart({ hash, size, chunks })
            ? size
            : (chunks?.length ?? 0) * 16 * 1024 ** 2,
        })),
      })),
    });
  });

  router.get('/history', async (req, res) => {
    const { offset } = parseInput(
      z.strictObject({
        offset: z.coerce.number().int().min(0).max(100_000).default(0),
      }),
      req.query,
    );
    const rows = await listWebImports(db, libraryOwner(res.locals), offset, 21);
    res.json({
      items: rows.slice(0, 20),
      nextOffset: rows.length > 20 ? offset + 20 : null,
    });
  });

  router.get('/history/:id', async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    parseInput(z.strictObject({}), req.query);
    const [job] = await listWebImports(db, libraryOwner(res.locals), 0, 1, id);
    if (!job) throw importNotFound();
    res.json(job);
  });

  router.get('/:id/entries', async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    const { offset } = parseInput(
      z.strictObject({
        offset: z.coerce.number().int().min(0).max(50000).default(0),
      }),
      req.query,
    );
    const owner = libraryOwner(res.locals);
    const [job] = await db.query(
      `SELECT id FROM import_jobs WHERE owner_id = $1 AND id = $2 AND web_source IS NOT NULL
        AND web_source->'preparation'->>'phase' IS DISTINCT FROM 'preparing'
        AND web_source->>'staging' IS DISTINCT FROM 'true'`,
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
    if (
      (req.method === 'POST' || req.method === 'PUT') &&
      req.get('authorization') === undefined
    )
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
      const report = await inspect(parts);
      res.json(report);
    } finally {
      await releaseWebImport(runner);
    }
  });
  router.post('/start', async (req, res) => {
    validateRoute(req);
    const { sources, revision, ...options } = parseInput(
      confirmInbox,
      req.body,
    );
    const user = currentUser(res.locals);
    const root = inboxFor(user.email);
    if (!root) throw disabledInbox();
    await validateDestinations(libraryOwner(res.locals), options);
    if (!revision)
      throw new HttpError(
        409,
        'IMPORT_PREPARATION_REQUIRED',
        'Revisa el contenido antes de iniciar la importación.',
      );
    const id = await launch(libraryOwner(res.locals), async (runner) => {
      const parts = await resolveTakeoutSources(root, sources);
      const report = await inspectedRevision(parts, revision);
      return runner.manager.transaction(async (manager) => {
        const selected = await resolveImportDestinations(
          manager,
          libraryOwner(res.locals),
          options,
          report.groups.map(([path]) => path),
        );
        const source = {
          kind: 'inbox',
          sources,
          revision,
          ...selected,
        } as const;
        const id = await openWebImport(
          runner,
          libraryOwner(res.locals),
          source,
        );
        return { id, parts, ...source };
      });
    });
    res.status(202).json({ id });
  });

  async function inspectedRevision(parts: TakeoutPart[], expected: string) {
    const report = await inspect(parts);
    if (expected !== report.revision)
      throw new HttpError(
        409,
        'IMPORT_SOURCE_CHANGED',
        'La fuente cambió después de la revisión. Analiza el contenido otra vez.',
      );
    return report;
  }

  async function validateDestinations(
    owner: string,
    options: {
      albumIds?: string[];
      tagIds?: string[];
      newAlbumName?: string;
      preserveFolders?: boolean;
      groupAlbums?: Record<string, string>;
    },
  ) {
    const { albumIds, tagIds } = options;
    if (albumIds?.length) {
      const albums: { count: number }[] = await db.query(
        'SELECT count(*)::integer AS count FROM albums WHERE owner_id = $1 AND id = ANY($2::uuid[]) AND rules IS NULL',
        [owner, albumIds],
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
        [owner, tagIds],
      );
      if (tags[0]?.count !== new Set(tagIds).size)
        throw new HttpError(
          404,
          'TAG_NOT_FOUND',
          'Una de las etiquetas no existe.',
        );
    }
  }

  router.post('/archive/prepare', async (req, res) => {
    validateRoute(req);
    const { parts } = parseInput(
      z.strictObject({ parts: archiveManifest }),
      req.body,
    );
    const owner = libraryOwner(res.locals);
    if (parts.some((part) => part.folder)) {
      const limits = await readLimits(db);
      if (
        parts.length !== 1 ||
        parts[0]?.size === undefined ||
        parts[0].size > 16 * 1024 ** 3 + 8 * 1024 ** 2 + 4
      )
        throw new HttpError(
          413,
          'TAKEOUT_TOO_LARGE',
          'La carpeta supera el limite de importacion.',
        );
      enforceSize(parts[0].size, limits.folder, 'La carpeta');
    }
    const id = await withVolume((runner) =>
      beginArchivePreparation(runner, owner, parts),
    );
    res.status(201).json({ id });
  });
  router.post('/archive/:id/parts/:part', async (req, res) => {
    parseInput(z.strictObject({}), req.query);
    const { id, part } = parseInput(
      jobParams.extend({ part: z.coerce.number().int().min(0).max(127) }),
      req.params,
    );
    const owner = libraryOwner(res.locals);
    await withVolume((runner, volume) =>
      receivePreparedPart(req, volume, runner, owner, id, part),
    );
    res.sendStatus(204);
  });
  router.get('/archive/:id/parts/:part', async (req, res) => {
    const { id, part } = parseInput(
      jobParams.extend({ part: z.coerce.number().int().min(0).max(127) }),
      req.params,
    );
    const owner = libraryOwner(res.locals);
    const item = await withVolume(
      async (runner) => (await pendingArchive(runner, owner, id)).parts[part],
    );
    if (!item) throw importNotFound();
    res.json({ chunks: item.chunks ?? [], received: completePart(item) });
  });
  router.put('/archive/:id/parts/:part', async (req, res) => {
    const { id, part } = parseInput(
      jobParams.extend({ part: z.coerce.number().int().min(0).max(127) }),
      req.params,
    );
    const { offset } = parseInput(
      z.strictObject({ offset: z.coerce.number().int().nonnegative() }),
      req.query,
    );
    const owner = libraryOwner(res.locals);
    await withVolume(async (runner, volume) => {
      const plan = await pendingArchive(runner, owner, id);
      const item = plan.parts[part];
      if (!item) throw importNotFound();
      if (item.hash) {
        if (
          item.chunks?.[offset / (16 * 1024 ** 2)] !==
          req.get('x-photos-sha256')
        )
          throw importNotFound();
        return;
      }
      item.chunks ??= [];
      const count = item.chunks.length;
      const hash = await writeArchiveChunk(
        req,
        volume,
        id,
        part,
        offset,
        item.size,
        item.chunks,
      );
      if (hash) item.hash = hash;
      if (item.chunks.length !== count)
        await saveArchivePreparation(runner, owner, id, plan);
    });
    res.sendStatus(204);
  });
  router.post('/archive/:id/discard', async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    const owner = libraryOwner(res.locals);
    await withVolume(async (runner, volume) => {
      const plan = await pendingArchive(runner, owner, id);
      if (plan.parts.some((p) => p.hash || p.chunks?.length))
        await discardTakeoutArchives(volume, id);
      await runner.query(
        "UPDATE import_jobs SET status='cancelled', web_source=NULL, preparation_expires_at=NULL, updated_at=now() WHERE id=$1 AND owner_id=$2 AND web_source->'preparation'->>'phase'='preparing'",
        [id, owner],
      );
    });
    res.sendStatus(204);
  });
  router.post('/archive/:id/analyze', async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    parseInput(z.strictObject({}), req.query);
    const owner = libraryOwner(res.locals);
    const report = await withVolume(async (runner, volume) => {
      const preparation = await pendingArchive(runner, owner, id);
      if (
        req.get('prefer') === 'respond-async' ||
        preparation.parts.reduce((n, p) => n + p.size, 0) > 16 * 1024 ** 2
      ) {
        await requestAnalysis(runner, owner, id, preparation);
        return;
      }
      const result = await inspect(
        await preparedArchivePaths(
          volume,
          id,
          preparation,
          Math.min(
            volume.maxBytes,
            ((await readLimits(db)).media ?? 2048) * 1024 ** 2,
          ),
        ),
      );
      preparation.revision = result.revision;
      await saveArchivePreparation(runner, owner, id, preparation);
      return result;
    });
    if (!report) {
      res.status(202).json({ id });
      return;
    }
    res.json(report);
  });
  router.get('/archive/:id/analyze', async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    parseInput(z.strictObject({}), req.query);
    res
      .set('Cache-Control', 'private, no-store')
      .json(await analysisState(db, libraryOwner(res.locals), id));
  });
  router.post('/archive/:id/confirm', async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    parseInput(z.strictObject({}), req.query);
    const options = parseInput(
      z.strictObject(importDestinationFields),
      req.body,
    );
    const owner = libraryOwner(res.locals);
    await validateDestinations(owner, options);
    await launch(owner, async (runner, volume) => {
      const preparation = await pendingArchive(runner, owner, id);
      if (!preparation.revision)
        throw new HttpError(
          409,
          'IMPORT_PREPARATION_REQUIRED',
          'Analiza las partes antes de confirmar la importación.',
        );
      const revision = preparation.revision;
      const cached = await analysisState(db, owner, id);
      const report =
        cached.phase === 'ready' && cached.preview?.revision === revision
          ? (cached.preview as Awaited<ReturnType<typeof inspect>>)
          : undefined;
      const parts = report
        ? []
        : await preparedArchivePaths(
            volume,
            id,
            preparation,
            Math.min(
              volume.maxBytes,
              ((await readLimits(db)).media ?? 2048) * 1024 ** 2,
            ),
          );
      const checked = report ?? (await inspectedRevision(parts, revision));
      preparation.phase = 'confirmed';
      return runner.manager.transaction(async (manager) => {
        const selected = await resolveImportDestinations(
          manager,
          owner,
          options,
          checked.groups.map(([path]) => path),
        );
        const source = {
          kind: 'archive',
          preparation,
          revision,
          ...selected,
        } as const;
        await runner.query(
          'UPDATE import_jobs SET web_source = $3 WHERE owner_id = $1 AND id = $2',
          [owner, id, source],
        );
        await openWebImport(runner, owner, source, id);
        return { id, parts, ...source };
      });
    });
    res.status(202).json({ id });
  });
  router.post('/folder', async (req, res) => {
    validateRoute(req);
    const owner = libraryOwner(res.locals);
    const length = req.get('content-length') ?? '';
    if (!/^\d+$/.test(length))
      throw new HttpError(
        411,
        'LENGTH_REQUIRED',
        'El navegador debe declarar el tamaño de la carpeta.',
      );
    const bytes = Number(length);
    if (bytes > maxFolderRequestBytes)
      throw new HttpError(
        413,
        'TAKEOUT_TOO_LARGE',
        'La carpeta supera el límite de importación.',
      );
    const prepared = await withVolume(async (runner, volume) => {
      const previousId = parseInput(
        z.uuid().optional(),
        req.get('x-photos-folder-id'),
      );
      const more =
        parseInput(
          z.literal('1').optional(),
          req.get('x-photos-folder-more'),
        ) === '1';
      const id = previousId ?? randomUUID();
      let previous = 0;
      if (previousId) {
        const [row] = await runner.query(
          `SELECT web_source FROM import_jobs WHERE id=$1 AND owner_id=$2 AND web_source->>'kind'='folder' AND web_source->>'staging'='true' AND web_source->>'accepting'='true' AND preparation_expires_at>now()`,
          [id, owner],
        );
        if (!row) throw importNotFound();
        previous = row.web_source.reserved;
      }
      const reserved = previous + bytes;
      if (reserved > maxFolderRequestBytes)
        throw new HttpError(
          413,
          'TAKEOUT_TOO_LARGE',
          'La carpeta supera los 16 GiB.',
        );
      const limits = await readLimits(db);
      enforceSize(reserved, limits.folder, 'La carpeta con sus metadatos');
      await checkPreparationBudget(runner, owner, reserved, previousId);
      const source = { kind: 'folder', staging: true, reserved };
      if (previousId)
        await runner.query(
          'UPDATE import_jobs SET web_source=$2 WHERE id=$1 AND owner_id=$3',
          [id, source, owner],
        );
      else
        await runner.query(
          `INSERT INTO import_jobs (id, owner_id, status, summary, web_source, preparation_expires_at)
 VALUES ($1,$2,'failed','{}',$3,now()+interval '48 hours')`,
          [id, owner, source],
        );
      await receiveTakeoutFolder(
        req,
        {
          ...volume,
          maxBytes: Math.min(
            volume.maxBytes,
            (limits.media ?? 2048) * 1024 ** 2,
          ),
        },
        id,
        { append: !!previousId, more, previous },
      );
      if (more) {
        await runner.query(
          'UPDATE import_jobs SET web_source=$2 WHERE id=$1 AND owner_id=$3',
          [id, { ...source, accepting: true }, owner],
        );
        return { id };
      }
      const preview = await inspect(
        await webSourceParts(volume, id, { kind: 'folder' }),
      );
      await runner.query(
        'UPDATE import_jobs SET summary = $3 WHERE owner_id = $1 AND id = $2',
        [owner, id, preview],
      );
      return { id, preview };
    });
    res.status(201).json(prepared);
  });
  router.post('/folder/:id/confirm', async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    parseInput(z.strictObject({}), req.query);
    const options = parseInput(
      z.strictObject(importDestinationFields),
      req.body,
    );
    const owner = libraryOwner(res.locals);
    await validateDestinations(owner, options);
    await launch(owner, async (runner, volume) => {
      const [folder] = await runner.query(
        `SELECT web_source->'reserved' AS reserved, summary->>'revision' AS revision FROM import_jobs WHERE owner_id = $1 AND id = $2
          AND web_source->>'kind' = 'folder' AND web_source->>'staging' = 'true' AND summary ? 'scanned'`,
        [owner, id],
      );
      if (!folder) throw importNotFound();
      const parts = await webSourceParts(volume, id, { kind: 'folder' });
      const revision: string = folder.revision;
      const report = await inspectedRevision(parts, revision);
      return runner.manager.transaction(async (manager) => {
        const selected = await resolveImportDestinations(
          manager,
          owner,
          options,
          report.groups.map(([path]) => path),
        );
        const source = {
          kind: 'folder',
          staging: false,
          reserved: folder.reserved,
          revision,
          ...selected,
        } as const;
        await runner.query(
          'UPDATE import_jobs SET web_source = $3 WHERE owner_id = $1 AND id = $2',
          [owner, id, source],
        );
        await openWebImport(runner, owner, source, id);
        return { id, parts, ...source };
      });
    });
    res.status(202).json({ id });
  });
  router.post('/:id/retry', async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    parseInput(z.strictObject({}), req.query);
    const user = currentUser(res.locals);
    await launch(libraryOwner(res.locals), async (runner, volume) => {
      const source = await retryWebSource(runner, libraryOwner(res.locals), id);
      await validateDestinations(libraryOwner(res.locals), source);
      const parts = await webSourceParts(
        volume,
        id,
        source,
        inboxFor(user.email),
      );
      await openWebImport(runner, libraryOwner(res.locals), source, id);
      return {
        id,
        parts,
        ...source,
      };
    });
    res.status(202).json({ id });
  });
  router.post('/:id/cancel', async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    parseInput(z.strictObject({}), req.query);
    await cancelWebImport(db, libraryOwner(res.locals), id);
    res.status(204).end();
  });
  return router;
}

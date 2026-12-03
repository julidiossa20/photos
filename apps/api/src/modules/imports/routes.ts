import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput, validateRoute } from '../../middlewares/validation.js';
import type { AuthService } from '../auth/service.js';
import { authenticate, currentUser } from '../auth/session-middleware.js';
import type { StorageSettings } from '../storage/volume.js';
import { receiveTakeoutFolder } from './folder-upload.js';
import { listTakeoutInbox, resolveTakeoutSources } from './inbox.js';
import { importTakeout } from './takeout-import.js';
import type { TakeoutPart } from './takeout-input.js';
import { inspectTakeout } from './takeout-inventory.js';

const selection = z.strictObject({
  sources: z
    .array(z.string().regex(/^[0-9a-f]{64}$/))
    .min(1)
    .max(128)
    .refine((ids) => ids.length === new Set(ids).size),
});
type ImportState = {
  id: string;
  owner: string;
  selection: string[];
  status: 'running' | 'finished' | 'failed' | 'cancelled';
  completed: number;
  total: number;
};

export function takeoutRoutes(
  db: DataSource,
  auth: AuthService,
  config: Config,
  storage?: StorageSettings,
) {
  const router = Router();
  const protectWeb = csrf(config);
  let latest: ImportState | undefined;
  let inspecting = false;
  router.use(secureTransport(config), authenticate(auth), (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  const inboxFor = (email: string) =>
    storage && config.TAKEOUT_INBOX_OWNER === email.toLowerCase()
      ? config.TAKEOUT_INBOX
      : undefined;

  function startImport(
    volume: StorageSettings,
    owner: string,
    sources: string[],
    parts: TakeoutPart[],
    dispose?: () => Promise<void>,
  ) {
    const retry =
      sources.length > 0 &&
      latest?.owner === owner &&
      latest.status === 'failed' &&
      latest.selection.join(',') === sources.join(',');
    const id = retry ? (latest?.id ?? randomUUID()) : randomUUID();
    const job: ImportState = {
      id,
      owner,
      selection: sources,
      status: 'running',
      completed: 0,
      total: 0,
    };
    latest = job;
    void importTakeout(db, volume, { ownerId: owner, jobId: id, parts })
      .then(({ status, completed, total }) =>
        Object.assign(job, { status, completed, total }),
      )
      .catch(() => {
        job.status = 'failed';
      })
      .finally(() => dispose?.().catch(() => undefined));
    return id;
  }

  router.get('/', async (req, res) => {
    validateRoute(req);
    const user = currentUser(res.locals);
    const root = inboxFor(user.email);
    const job = latest;
    let active = null;
    if (job?.owner === user.id) {
      let completed = job.completed;
      let total = job.total;
      if (job.status === 'running') {
        const [progress] = await db.query(
          `SELECT (summary->>'media')::integer AS total,
            (SELECT count(*)::integer FROM import_entries WHERE owner_id = $1 AND job_id = $2 AND status = 'finished') AS completed
          FROM import_jobs WHERE owner_id = $1 AND id = $2`,
          [user.id, job.id],
        );
        if (progress) ({ completed, total } = progress);
      }
      active = { status: job.status, completed, total };
    }
    res.json({
      available: Boolean(root),
      storageReady: Boolean(storage),
      sources: root ? await listTakeoutInbox(root) : [],
      active,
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
    if (!root)
      throw new HttpError(
        403,
        'TAKEOUT_INBOX_DISABLED',
        'La bandeja de Takeout no está habilitada para esta cuenta.',
      );
    if (inspecting || latest?.status === 'running')
      throw new HttpError(
        409,
        'TAKEOUT_BUSY',
        'Ya hay una revisión o importación en curso.',
      );
    inspecting = true;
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
      inspecting = false;
    }
  });
  router.post('/start', async (req, res) => {
    validateRoute(req);
    const { sources } = parseInput(selection, req.body);
    const user = currentUser(res.locals);
    const root = inboxFor(user.email);
    if (!root || !storage)
      throw new HttpError(
        403,
        'TAKEOUT_INBOX_DISABLED',
        'La bandeja de Takeout no está habilitada para esta cuenta.',
      );
    const parts = await resolveTakeoutSources(root, sources);
    if (inspecting || latest?.status === 'running')
      throw new HttpError(
        409,
        'TAKEOUT_BUSY',
        'Ya hay una revisión o importación en curso.',
      );
    const id = startImport(storage, user.id, sources, parts);
    res.status(202).json({ id });
  });
  router.post('/folder', async (req, res) => {
    validateRoute(req);
    if (!storage)
      throw new HttpError(
        503,
        'MEDIA_NOT_CONFIGURED',
        'Activa el almacenamiento multimedia para importar carpetas.',
      );
    if (inspecting || latest?.status === 'running')
      throw new HttpError(
        409,
        'TAKEOUT_BUSY',
        'Ya hay una revisión o importación en curso.',
      );
    inspecting = true;
    try {
      const { entries, dispose } = await receiveTakeoutFolder(
        req,
        storage.maxBytes,
      );
      const owner = currentUser(res.locals).id;
      async function* uploadedFiles() {
        yield* entries;
      }
      const id = startImport(storage, owner, [], [uploadedFiles], dispose);
      res.status(202).json({ id });
    } finally {
      inspecting = false;
    }
  });
  return router;
}

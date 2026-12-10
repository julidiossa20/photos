import { randomUUID } from 'node:crypto';
import type { DataSource, QueryRunner } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { StorageSettings } from '../storage/volume.js';
import {
  discardTakeoutArchives,
  discardTakeoutFolder,
  stagedTakeoutArchives,
  stagedTakeoutFolder,
} from './folder-upload.js';
import { resolveTakeoutSources } from './inbox.js';
import { importTakeout } from './takeout-import.js';
import type { TakeoutPart } from './takeout-input.js';

const lockClass = 1917834504;
const lockSql = `${lockClass}, 1`;
export const takeoutSelection = z
  .array(z.string().regex(/^[0-9a-f]{64}$/))
  .min(1)
  .max(128)
  .refine((ids) => ids.length === new Set(ids).size);
const sources = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('folder'),
  }),
  z.strictObject({
    kind: z.literal('archive'),
  }),
  z.strictObject({
    kind: z.literal('inbox'),
    sources: takeoutSelection,
    albumIds: z.array(z.uuid()).max(20).optional(),
    tagIds: z.array(z.uuid()).max(50).optional(),
  }),
]);
type Source = z.infer<typeof sources>;

const running = `EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory'
  AND classid = ${lockClass}::oid AND objid = 1::oid AND objsubid = 2 AND granted
  AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
  AND pid = job.web_worker_pid)`;

export const importJobStatusSql = `CASE
  WHEN job.web_source IS NOT NULL AND job.status = 'running' AND NOT ${running} THEN 'interrupted'
  ELSE job.status END`;

export async function acquireWebImport(db: DataSource) {
  const runner = db.createQueryRunner();
  await runner.connect();
  try {
    const [result]: { acquired: boolean }[] = await runner.query(
      `SELECT pg_try_advisory_lock(${lockSql}) AS acquired`,
    );
    if (!result?.acquired)
      throw new HttpError(
        409,
        'TAKEOUT_BUSY',
        'Ya hay una revisión o importación en curso.',
      );
    try {
      await runner.query(
        `UPDATE import_jobs SET status = 'failed', web_worker_pid = NULL
          WHERE status = 'running' AND web_worker_pid = pg_backend_pid()`,
      );
    } catch (error) {
      await releaseWebImport(runner);
      throw error;
    }
    return runner;
  } catch (error) {
    if (!runner.isReleased) await runner.release();
    throw error;
  }
}

export async function releaseWebImport(runner: QueryRunner) {
  try {
    await runner.query(`SELECT pg_advisory_unlock(${lockSql})`);
  } finally {
    await runner.release();
  }
}

export async function listWebImports(db: DataSource, owner: string) {
  return db.query<
    {
      id: string;
      status: 'running' | 'finished' | 'failed' | 'cancelled' | 'interrupted';
      completed: number;
      failed: number;
      total: number;
      kind: Source['kind'];
      preparationExpiresAt: string | null;
    }[]
  >(
    `SELECT job.id, ${importJobStatusSql} AS status,
        job.web_source->>'kind' AS kind,
        job.preparation_expires_at AS "preparationExpiresAt",
        COALESCE((job.summary->>'media')::integer, 0) AS total,
        counts.completed, counts.failed
      FROM (SELECT * FROM import_jobs WHERE owner_id = $1 AND web_source IS NOT NULL
        ORDER BY updated_at DESC, id DESC LIMIT 20) job
      CROSS JOIN LATERAL (
        SELECT count(*) FILTER (WHERE status = 'finished')::integer AS completed,
          count(*) FILTER (WHERE status = 'failed')::integer AS failed
        FROM import_entries WHERE job_id = job.id AND owner_id = $1
          AND entry_kind = 'media'
      ) counts
      ORDER BY job.updated_at DESC, job.id DESC`,
    [owner],
  );
}

export async function openWebImport(
  runner: QueryRunner,
  owner: string,
  source: Source,
  retry?: string,
) {
  if (retry) {
    await runner.query(
      `UPDATE import_jobs SET status = 'running', web_worker_pid = pg_backend_pid(),
      cancel_requested = false,
      preparation_expires_at = CASE WHEN preparation_expires_at IS NULL THEN now() + interval '48 hours' ELSE preparation_expires_at END,
      updated_at = now() WHERE owner_id = $1 AND id = $2`,
      [owner, retry],
    );
    return retry;
  }
  const id = randomUUID();
  await runner.query(
    `INSERT INTO import_jobs (id, owner_id, status, summary, web_source, web_worker_pid,
      preparation_received_at, preparation_expires_at)
    VALUES ($1, $2, 'running', '{}', $3, pg_backend_pid(), now(), now() + interval '48 hours')`,
    [id, owner, source],
  );
  return id;
}

export function importNotFound() {
  return new HttpError(
    404,
    'IMPORT_NOT_FOUND',
    'No se encontró la importación.',
  );
}

export async function cancelWebImport(
  db: DataSource,
  owner: string,
  id: string,
) {
  const [job] = await db.query(
    `WITH cancelled AS (
      UPDATE import_jobs job SET cancel_requested = true,
        status = CASE WHEN ${running} THEN 'running' ELSE 'cancelled' END,
        updated_at = now()
      WHERE owner_id = $1 AND id = $2 AND web_source IS NOT NULL AND status = 'running'
      RETURNING id
    ) SELECT id FROM cancelled`,
    [owner, id],
  );
  if (!job) throw importNotFound();
}

export async function retryWebSource(
  runner: QueryRunner,
  owner: string,
  id: string,
) {
  const [job] = await runner.query(
    'SELECT status, web_source FROM import_jobs WHERE owner_id = $1 AND id = $2 AND web_source IS NOT NULL',
    [owner, id],
  );
  if (!job) throw importNotFound();
  if (job.status === 'finished')
    throw new HttpError(409, 'IMPORT_FINISHED', 'La importación ya terminó.');
  return sources.parse(job.web_source);
}

export async function webSourceParts(
  storage: StorageSettings,
  id: string,
  source: Source,
  inbox?: string,
) {
  if (source.kind === 'inbox' && inbox)
    return resolveTakeoutSources(inbox, source.sources);
  if (source.kind === 'folder') {
    const folder = await stagedTakeoutFolder(storage, id).catch(
      () => undefined,
    );
    if (folder) return [folder];
  }
  if (source.kind === 'archive') {
    const archives = await stagedTakeoutArchives(storage, id).catch(
      () => undefined,
    );
    if (archives) return archives;
  }
  throw new HttpError(
    409,
    'IMPORT_SOURCE_UNAVAILABLE',
    'No se conservó la carga completa. Selecciona de nuevo la carpeta o las fuentes.',
  );
}

export async function failWebImport(
  runner: QueryRunner,
  owner: string,
  jobId: string,
) {
  await runner.query(
    `UPDATE import_jobs SET status = CASE WHEN cancel_requested THEN 'cancelled' ELSE 'failed' END,
      web_worker_pid = NULL, updated_at = now() WHERE owner_id = $1 AND id = $2 AND status = 'running'`,
    [owner, jobId],
  );
}

export function runWebImport(
  db: DataSource,
  runner: QueryRunner,
  storage: StorageSettings,
  ownerId: string,
  jobId: string,
  parts: TakeoutPart[],
  kind: Source['kind'],
  albumIds?: string[],
  tagIds?: string[],
) {
  void importTakeout(db, storage, {
    ownerId,
    jobId,
    parts,
    runner,
    albumIds,
    tagIds,
    async shouldCancel() {
      const [job] = await runner.query(
        'SELECT cancel_requested FROM import_jobs WHERE owner_id = $1 AND id = $2',
        [ownerId, jobId],
      );
      return job?.cancel_requested === true;
    },
  })
    .then(async ({ status }) => {
      if (kind === 'folder' && status === 'finished')
        await discardTakeoutFolder(storage, jobId);
      if (kind === 'archive' && status === 'finished')
        await discardTakeoutArchives(storage, jobId);
    })
    .catch(() => failWebImport(runner, ownerId, jobId))
    .finally(() => releaseWebImport(runner))
    .catch(() => undefined);
}

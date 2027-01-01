import type {
  DerivativeScan,
  MediaMaintenance,
  ProcessingFailure,
} from '@photos/shared';
import type { DataSource } from 'typeorm';
import { derivativeExists } from '../processing/derivatives.js';
import type { StorageSettings } from '../storage/volume.js';

const scanBatch = 100;

export async function mediaMaintenance(
  db: Pick<DataSource, 'query'>,
  owner: string,
): Promise<MediaMaintenance> {
  const [counts, failures]: [
    { status: string; playback: boolean; count: number }[],
    { id: string; name: string; error: ProcessingFailure | null }[],
  ] = await Promise.all([
    db.query(
      `SELECT status, last_error IS NOT DISTINCT FROM 'playback' AS playback,
        count(*)::integer AS count
      FROM processing_jobs WHERE owner_id = $1 GROUP BY 1, 2`,
      [owner],
    ),
    db.query(
      `SELECT item.id, COALESCE(item.metadata->>'title', item.metadata->>'originalName') AS name,
        job.last_error AS error
      FROM processing_jobs job JOIN media item ON item.owner_id = job.owner_id AND item.id = job.media_id
      WHERE job.owner_id = $1 AND job.status = 'failed'
      ORDER BY item.id LIMIT 50`,
      [owner],
    ),
  ]);
  const total = (status: string) =>
    counts
      .filter((row) => row.status === status)
      .reduce((sum, row) => sum + row.count, 0);
  return {
    ready: total('ready'),
    pending: total('pending'),
    running: total('running'),
    failed: total('failed'),
    withoutPlayback: counts
      .filter((row) => row.status === 'ready' && row.playback)
      .reduce((sum, row) => sum + row.count, 0),
    failures,
  };
}

export async function retryFailedMedia(
  db: Pick<DataSource, 'query'>,
  owner: string,
  ids?: string[],
) {
  const [row]: { count: number }[] = await db.query(
    `WITH updated AS (
      UPDATE processing_jobs SET status = 'pending', attempts = 0, available_at = now(),
        lease_token = NULL, lease_until = NULL, recovery_attempts = 0, recovered_at = NULL
      WHERE owner_id = $1 AND status = 'failed' AND ($2::uuid[] IS NULL OR media_id = ANY($2::uuid[]))
      RETURNING media_id
    ) SELECT count(*)::integer AS count FROM updated`,
    [owner, ids ?? null],
  );
  return row?.count ?? 0;
}

// Walks ready jobs in id order, one bounded batch per request, and requeues
// the ones whose thumbnail or preview is no longer on disk.
export async function scanDerivatives(
  db: Pick<DataSource, 'query'>,
  storage: StorageSettings,
  owner: string,
  after: string | undefined,
  signal?: AbortSignal,
): Promise<DerivativeScan> {
  const jobs: { id: string }[] = await db.query(
    `SELECT media_id AS id FROM processing_jobs
    WHERE owner_id = $1 AND status = 'ready' AND ($2::uuid IS NULL OR media_id > $2::uuid)
    ORDER BY media_id LIMIT ${scanBatch}`,
    [owner, after ?? null],
  );
  const missing: string[] = [];
  for (const { id } of jobs) {
    signal?.throwIfAborted();
    if (
      !(await derivativeExists(storage, owner, id, 'thumbnail')) ||
      !(await derivativeExists(storage, owner, id, 'preview'))
    )
      missing.push(id);
  }
  let requeued = 0;
  if (missing.length) {
    const [row]: { count: number }[] = await db.query(
      `WITH updated AS (
        UPDATE processing_jobs SET status = 'pending', attempts = 0, available_at = now(),
          last_error = NULL, recovery_attempts = 0, recovered_at = NULL
        WHERE owner_id = $1 AND status = 'ready' AND media_id = ANY($2::uuid[])
        RETURNING media_id
      ) SELECT count(*)::integer AS count FROM updated`,
      [owner, missing],
    );
    requeued = row?.count ?? 0;
  }
  return {
    checked: jobs.length,
    requeued,
    next: jobs.length === scanBatch ? (jobs.at(-1)?.id ?? null) : null,
  };
}

import { randomUUID } from 'node:crypto';
import type { MediaMetadata, MediaMime } from '@photos/shared';
import type { DataSource } from 'typeorm';
import type { StorageSettings } from '../storage/volume.js';
import { publishDerivatives } from './derivatives.js';

type Job = {
  id: string;
  owner_id: string;
  sha256: string;
  mime: MediaMime;
  metadata: MediaMetadata;
};

export async function processNext(db: DataSource, storage: StorageSettings) {
  await db.query(`UPDATE processing_jobs SET status = 'failed', lease_until = NULL, lease_token = NULL
    WHERE status = 'running' AND lease_until < now() AND attempts >= 3`);
  const token = randomUUID();
  const jobs: Job[] = await db.query(
    `
    WITH candidate AS (
      SELECT media_id FROM processing_jobs
      WHERE attempts < 3 AND (
        (status = 'pending' AND available_at <= now()) OR
        (status = 'running' AND lease_until < now())
      ) ORDER BY available_at, media_id LIMIT 1 FOR UPDATE SKIP LOCKED
    ), claimed AS (
      UPDATE processing_jobs job SET status = 'running', attempts = attempts + 1,
        lease_token = $1, lease_until = now() + interval '2 minutes'
      FROM candidate WHERE job.media_id = candidate.media_id RETURNING job.media_id
    )
    SELECT item.id, item.owner_id, item.sha256, original.mime, item.metadata
    FROM claimed JOIN media item ON item.id = claimed.media_id
    JOIN media_objects original USING (owner_id, sha256)
  `,
    [token],
  );
  const job = jobs[0];
  if (!job) return null;
  let hash: string | null;
  try {
    hash = await publishDerivatives(storage, {
      id: job.id,
      owner: job.owner_id,
      sha256: job.sha256,
      mime: job.mime,
      orientation: job.metadata.orientation,
    });
  } catch {
    await db.query(
      `UPDATE processing_jobs SET
      status = CASE WHEN attempts >= 3 THEN 'failed' ELSE 'pending' END,
      available_at = now() + attempts * interval '30 seconds', lease_until = NULL, lease_token = NULL
      WHERE media_id = $1 AND lease_token = $2`,
      [job.id, token],
    );
    return 'retry' as const;
  }
  await db.query(
    `
    UPDATE processing_jobs SET status = 'ready', lease_until = NULL, lease_token = NULL, photo_hash = $3
    WHERE media_id = $1 AND lease_token = $2
  `,
    [job.id, token, hash],
  );
  return 'ready' as const;
}

import { randomUUID } from 'node:crypto';
import type { MediaMetadata, MediaMime } from '@photos/shared';
import type { DataSource } from 'typeorm';
import type { StorageSettings } from '../storage/volume.js';
import { thumbnailQuality, stageDerivatives } from './derivatives.js';
import {
  classifyProcessingFailure,
  type ProcessingFailure,
} from './failures.js';

type Job = {
  id: string;
  owner_id: string;
  sha256: string;
  mime: MediaMime;
  metadata: MediaMetadata;
  family: boolean;
};

export async function completeProcessing(
  db: DataSource,
  id: string,
  token: string,
  staged: Pick<
    Awaited<ReturnType<typeof stageDerivatives>>,
    'hash' | 'publish'
  > & {
    quality?: { focus: number; exposure: number } | undefined;
    failure?: ProcessingFailure | null;
  },
) {
  return db.transaction(async (manager) => {
    const [lease] = await manager.query(
      `SELECT media_id FROM processing_jobs WHERE media_id = $1 AND lease_token = $2
        AND status = 'running' AND lease_until > clock_timestamp() FOR UPDATE`,
      [id, token],
    );
    if (!lease) return false;
    await staged.publish();
    await manager.query(
      `UPDATE processing_jobs SET status = 'ready', lease_until = NULL,
        lease_token = NULL, photo_hash = $2,focus_score=$3,exposure_score=$4,
        last_error = $5 WHERE media_id = $1`,
      [
        id,
        staged.hash,
        staged.quality?.focus ?? null,
        staged.quality?.exposure ?? null,
        staged.failure ?? null,
      ],
    );
    return true;
  });
}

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
    SELECT item.id, item.owner_id, item.sha256, original.mime, item.metadata,
      EXISTS (SELECT 1 FROM libraries WHERE id = item.owner_id AND personal_owner IS NULL) AS family
    FROM claimed JOIN media item ON item.id = claimed.media_id
    JOIN media_objects original USING (owner_id, sha256)
  `,
    [token],
  );
  const job = jobs[0];
  if (!job) {
    if (await indexSimilarities(db)) return 'ready' as const;
    return measureExisting(db, storage);
  }
  let staged: Awaited<ReturnType<typeof stageDerivatives>> | undefined;
  try {
    staged = await stageDerivatives(storage, {
      id: job.id,
      owner: job.owner_id,
      sha256: job.sha256,
      mime: job.mime,
      orientation: job.metadata.orientation,
      durationSeconds: job.metadata.video?.durationSeconds ?? null,
      family: job.family,
    });
    return (await completeProcessing(db, job.id, token, staged))
      ? 'ready'
      : 'retry';
  } catch (error) {
    await db.query(
      `UPDATE processing_jobs SET
      status = CASE WHEN attempts >= 3 THEN 'failed' ELSE 'pending' END,
      available_at = now() + attempts * interval '30 seconds', lease_until = NULL, lease_token = NULL,
      last_error = $3
      WHERE media_id = $1 AND lease_token = $2 AND lease_until > clock_timestamp()`,
      [job.id, token, classifyProcessingFailure(error)],
    );
    return 'retry' as const;
  } finally {
    await staged?.dispose().catch(() => undefined);
  }
}

// Only use idle slots. A failed measurement must not invalidate a ready preview.
async function measureExisting(db: DataSource, storage: StorageSettings) {
  const [next]: { id: string; owner: string }[] = await db.query(`
 WITH candidate AS (
 SELECT media_id FROM processing_jobs WHERE status='ready' AND photo_hash IS NOT NULL AND focus_score IS NULL AND analysis_after<=now()
 ORDER BY analysis_after,media_id LIMIT 1 FOR UPDATE SKIP LOCKED
 )
 UPDATE processing_jobs job SET analysis_after=now()+interval '1 hour' FROM candidate
 WHERE job.media_id=candidate.media_id RETURNING job.media_id AS id,job.owner_id AS owner`);
  if (!next) return null;
  try {
    const quality = await thumbnailQuality(storage, next.owner, next.id);
    await db.query(
      "UPDATE processing_jobs SET focus_score=$2, exposure_score=$3 WHERE media_id=$1 AND status='ready' AND focus_score IS NULL",
      [next.id, quality.focus, quality.exposure],
    );
    return 'ready' as const;
  } catch {
    return 'retry' as const;
  }
}

// Seven disjoint bands guarantee a common band for hashes at distance <= 6.
// Equal hashes form a single bucket at read time instead of a quadratic clique.
export async function indexSimilarities(db: DataSource) {
  return db.transaction(async (manager) => {
    const queue: { id: string }[] = await manager.query(
      'SELECT media_id AS id FROM similarity_queue ORDER BY media_id LIMIT 32 FOR UPDATE SKIP LOCKED',
    );
    if (!queue.length) return 0;
    const ids = queue.map((row) => row.id);
    await manager.query(
      'DELETE FROM similarity_links WHERE a=ANY($1::uuid[]) OR b=ANY($1::uuid[])',
      [ids],
    );
    const bands = Array.from(
      { length: 7 },
      (_, i) =>
        `substr(b.photo_hash::text,${1 + 9 * i},9)=substr(a.photo_hash::text,${1 + 9 * i},9)`,
    );
    await manager.query(
      `INSERT INTO similarity_links(owner_id,a,b,distance)
 SELECT a.owner_id,least(a.media_id,b.media_id),greatest(a.media_id,b.media_id),bit_count(a.photo_hash # b.photo_hash)
 FROM processing_jobs a JOIN processing_jobs b ON a.owner_id=b.owner_id AND b.photo_hash IS NOT NULL AND (${bands.join(' OR ')})
 WHERE a.media_id=ANY($1::uuid[]) AND a.status='ready' AND b.status='ready'
 AND a.photo_hash<>b.photo_hash AND bit_count(a.photo_hash # b.photo_hash)<=6
 ON CONFLICT DO NOTHING`,
      [ids],
    );
    await manager.query(
      'DELETE FROM similarity_queue WHERE media_id=ANY($1::uuid[])',
      [ids],
    );
    return ids.length;
  });
}

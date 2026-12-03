import type { DataSource } from 'typeorm';
import { findMedia } from './catalog.js';

export async function similarPhotos(db: DataSource, owner: string, id: string) {
  const item = await findMedia(db, owner, id);
  if (item.trashed_at || item.metadata.kind !== 'photo')
    return { available: false, items: [] };
  const [reference]: { photo_hash: string }[] = await db.query(
    "SELECT photo_hash FROM processing_jobs WHERE owner_id = $1 AND media_id = $2 AND status = 'ready' AND photo_hash IS NOT NULL",
    [owner, id],
  );
  if (!reference) return { available: false, items: [] };
  const items = await db.query(
    `SELECT item.id, item.metadata->>'title' AS title, item.metadata->>'originalName' AS "originalName",
       COALESCE(abs(extract(epoch FROM ((item.metadata->'capturedAt'->>'instant')::timestamptz - $4::timestamptz))) <= 3, false) AS "possibleBurst"
     FROM processing_jobs job JOIN media item ON item.id = job.media_id AND item.owner_id = job.owner_id
     WHERE job.owner_id = $1 AND job.media_id <> $2 AND job.status = 'ready'
       AND item.trashed_at IS NULL AND bit_count(job.photo_hash # $3::bit(64)) <= 6
     ORDER BY bit_count(job.photo_hash # $3::bit(64)), item.id LIMIT 20`,
    [
      owner,
      id,
      reference.photo_hash,
      item.metadata.capturedAt?.instant ?? null,
    ],
  );
  return { available: true, items };
}

import type { PhotoMatches } from '@photos/shared';
import type { DataSource } from 'typeorm';
import { findMedia } from './catalog.js';
import { photoGroupForMedia } from './photo-groups.js';

export async function similarPhotos(
  db: DataSource,
  owner: string,
  id: string,
): Promise<PhotoMatches> {
  const item = await findMedia(db, owner, id);
  if (item.trashed_at || item.metadata.kind !== 'photo')
    return { available: false, items: [], group: null };
  const group = await photoGroupForMedia(db, owner, id);
  const [reference]: { photo_hash: string }[] = await db.query(
    "SELECT photo_hash FROM processing_jobs WHERE owner_id = $1 AND media_id = $2 AND status = 'ready' AND photo_hash IS NOT NULL",
    [owner, id],
  );
  if (!reference) return { available: false, items: [], group };
  const items: PhotoMatches['items'] = await db.query(
    `SELECT item.id, item.metadata->>'title' AS title, item.metadata->>'originalName' AS "originalName",
       COALESCE(abs(extract(epoch FROM ((item.metadata->'capturedAt'->>'instant')::timestamptz - $4::timestamptz))) <= 3, false) AS "possibleBurst",
       COALESCE(bit_count(job.photo_hash # $3::bit(64)) <= 2 AND
         (item.metadata->>'width' <> $5 OR item.metadata->>'height' <> $6), false) AS "possibleVersion",
       member.media_id IS NOT NULL AS grouped
     FROM processing_jobs job JOIN media item ON item.id = job.media_id AND item.owner_id = job.owner_id
     LEFT JOIN photo_group_members member ON member.owner_id = item.owner_id AND member.media_id = item.id
     WHERE job.owner_id = $1 AND job.media_id <> $2 AND job.status = 'ready'
       AND item.trashed_at IS NULL AND item.metadata->>'kind' = 'photo'
       AND bit_count(job.photo_hash # $3::bit(64)) <= 6
     ORDER BY bit_count(job.photo_hash # $3::bit(64)), item.id LIMIT 20`,
    [
      owner,
      id,
      reference.photo_hash,
      item.metadata.capturedAt?.instant ?? null,
      item.metadata.width?.toString() ?? null,
      item.metadata.height?.toString() ?? null,
    ],
  );
  return { available: true, items, group };
}

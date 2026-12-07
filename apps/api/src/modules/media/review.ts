import type {
  OrganizationNeed,
  ReviewResult,
  ReviewState,
  ReviewSummary,
  ReviewUpdate,
} from '@photos/shared';
import type { DataSource } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import { captureTimeSql, libraryVisibility } from './timeline.js';

export const reviewNeedsSql: Record<OrganizationNeed, string> = {
  album:
    'NOT EXISTS (SELECT 1 FROM album_media member WHERE (member.owner_id, member.media_id) = (item.owner_id, item.id))',
  capture: `${captureTimeSql} = ''`,
  tags: 'NOT EXISTS (SELECT 1 FROM media_tag_memberships member WHERE (member.owner_id, member.media_id) = (item.owner_id, item.id))',
  location: "item.metadata->'location'->>'latitude' IS NULL",
};

const importKey = `(COALESCE(item.metadata->>'importedAt', '') COLLATE "C")`;

export async function summarizeReview(
  db: DataSource,
  owner: string,
): Promise<ReviewSummary> {
  const [row]: [ReviewSummary['states'] & ReviewSummary['needs']] =
    await db.query(
      `SELECT count(*) FILTER (WHERE review_state = 'pending')::integer AS pending,
      count(*) FILTER (WHERE review_state = 'reviewed')::integer AS reviewed,
      count(*) FILTER (WHERE review_state = 'deferred')::integer AS deferred,
      count(*) FILTER (WHERE album.media_id IS NULL)::integer AS album,
      count(*) FILTER (WHERE ${reviewNeedsSql.capture})::integer AS capture,
      count(*) FILTER (WHERE tag.media_id IS NULL)::integer AS tags,
      count(*) FILTER (WHERE ${reviewNeedsSql.location})::integer AS location
    FROM media item
    LEFT JOIN (SELECT DISTINCT media_id FROM album_media WHERE owner_id = $1) album ON album.media_id = item.id
    LEFT JOIN (SELECT DISTINCT media_id FROM media_tag_memberships WHERE owner_id = $1) tag ON tag.media_id = item.id
    WHERE item.owner_id = $1 AND ${libraryVisibility}`,
      [owner],
    );
  const { pending, reviewed, deferred, ...needs } = row;
  return { states: { pending, reviewed, deferred }, needs };
}

export async function saveReviewPosition(
  db: DataSource,
  owner: string,
  id: string,
) {
  const rows: { owner_id: string }[] = await db.query(
    `WITH saved AS (
      INSERT INTO media_review_resume(owner_id, media_id, imported_key)
      SELECT item.owner_id, item.id, ${importKey} FROM media item
      WHERE item.owner_id = $1 AND item.id = $2 AND ${libraryVisibility}
      ON CONFLICT (owner_id) DO UPDATE SET media_id = excluded.media_id, imported_key = excluded.imported_key
      RETURNING owner_id
    ) SELECT owner_id FROM saved`,
    [owner, id],
  );
  if (!rows.length)
    throw new HttpError(404, 'MEDIA_NOT_FOUND', 'No se encontró el archivo.');
}

export async function nextReview(
  db: DataSource,
  owner: string,
  after?: string,
) {
  const [result]: [{ id: string | null }] = await db.query(
    `WITH position AS (
      SELECT media_id, imported_key FROM media_review_resume WHERE owner_id = $1 AND $2::uuid IS NULL
      UNION ALL
      SELECT item.id, ${importKey} FROM media item WHERE item.owner_id = $1 AND item.id = $2
    )
    SELECT COALESCE(
      CASE WHEN EXISTS (SELECT 1 FROM position) THEN
      (SELECT item.id FROM media item WHERE item.owner_id = $1 AND ${libraryVisibility}
        AND item.review_state = 'pending'
        AND (${importKey}, item.id) <= ((SELECT imported_key FROM position) COLLATE "C", (SELECT media_id FROM position))
        AND ($2::uuid IS NULL OR item.id <> $2)
        ORDER BY ${importKey} DESC, item.id DESC LIMIT 1) END,
      (SELECT item.id FROM media item WHERE item.owner_id = $1 AND ${libraryVisibility} AND item.review_state = 'pending'
        AND item.id IS DISTINCT FROM $2::uuid ORDER BY ${importKey} DESC, item.id DESC LIMIT 1)
    ) AS id`,
    [owner, after ?? null],
  );
  return result;
}

export function updateReview(
  db: DataSource,
  owner: string,
  { state, targets, undo }: ReviewUpdate,
): Promise<ReviewResult> {
  return db.transaction(async (manager) => {
    const rows: {
      id: string;
      review_state: ReviewState;
      review_revision: number;
    }[] = await manager.query(
      `SELECT item.id, item.review_state, item.review_revision FROM media item
      WHERE item.owner_id = $1 AND item.id = ANY($2::uuid[]) AND ${libraryVisibility}
      ORDER BY item.id FOR UPDATE`,
      [owner, targets.map(({ id }) => id)],
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const items: ReviewResult['items'] = targets.map(({ id, revision }) => {
      const row = byId.get(id);
      if (!row) return { id, status: 'unavailable' };
      if (
        undo &&
        (revision !== row.review_revision ||
          row.review_state === 'pending' ||
          state === 'reviewed')
      )
        return { id, status: 'conflict' };
      if (state === row.review_state) return { id, status: 'unchanged' };
      if (
        revision !== row.review_revision ||
        (row.review_state === 'reviewed' && state === 'deferred' && !undo)
      )
        return { id, status: 'conflict' };
      return { id, status: 'applied' };
    });
    const applied = items
      .filter(({ status }) => status === 'applied')
      .map(({ id }) => id);
    if (applied.length)
      await manager.query(
        `UPDATE media SET review_state = $3, review_revision = review_revision + 1,
        reviewed_at = CASE WHEN $3 = 'reviewed' THEN now() ELSE NULL END
       WHERE owner_id = $1 AND id = ANY($2::uuid[])`,
        [owner, applied, state],
      );
    return { items };
  });
}

import { mediaTimelineSchema } from '@photos/shared';
import type { DataSource } from 'typeorm';

export const libraryVisibility = `item.trashed_at IS NULL
  AND (item.metadata->>'archived') IS DISTINCT FROM 'true'`;

// Use the original local calendar date when known. Empty sorts after dated
// months in descending order without treating the import date as capture.
export const captureMonthSql = `COALESCE(left(COALESCE(
  item.metadata->'capturedAt'->>'localTime',
  item.metadata->'capturedAt'->>'instant'
), 7), '')`;

export const captureTimeSql = `rtrim(COALESCE(
  item.metadata->'capturedAt'->>'localTime',
  item.metadata->'capturedAt'->>'instant', ''
), 'Z')`;

export async function summarizeMediaTimeline(db: DataSource, ownerId: string) {
  const rows: { period: string; count: number; coverId: string | null }[] =
    await db.query(
      `SELECT ${captureMonthSql} AS period, count(*)::integer AS count,
        min(item.id::text) FILTER (WHERE processing.status = 'ready') AS "coverId"
      FROM media item
      JOIN processing_jobs processing
        ON processing.owner_id = item.owner_id AND processing.media_id = item.id
      WHERE item.owner_id = $1 AND ${libraryVisibility}
      GROUP BY 1 ORDER BY 1 DESC`,
      [ownerId],
    );
  return mediaTimelineSchema.parse({
    months: rows.filter(({ period }) => period !== ''),
    undated: rows.find(({ period }) => period === '')?.count ?? 0,
  });
}

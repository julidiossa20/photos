import { type GpsAuditPage, gpsAuditKinds } from '@photos/shared';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { locationPoint, validLocation } from './geography-sql.js';

export const gpsAuditQuery = z.strictObject({
  status: z.enum(gpsAuditKinds).optional(),
  after: z.uuid().optional(),
});

export async function auditLocations(
  db: DataSource,
  owner: string,
  query: z.infer<typeof gpsAuditQuery>,
): Promise<GpsAuditPage> {
  const rows: GpsAuditPage['items'] = await db.query(
    `WITH entries AS (
      SELECT item.id, COALESCE(item.metadata->>'title', item.metadata->>'originalName') AS title,
        COALESCE(job.status = 'ready', false) AS ready,
        ARRAY_REMOVE(ARRAY[
          CASE WHEN (${validLocation('item')}) THEN 'located'
            WHEN item.metadata->'location' IS NULL OR item.metadata->'location' = 'null'::jsonb THEN 'missing' END,
          CASE WHEN item.metadata->'invalidLocationSources' IS NOT NULL OR source.invalid
            OR (jsonb_typeof(item.metadata->'location') IS DISTINCT FROM 'null'
              AND item.metadata->'location' IS NOT NULL AND NOT (${validLocation('item')})) THEN 'invalid' END,
          CASE WHEN item.metadata->'conflicts' ? 'location' OR source.conflicting THEN 'conflict' END,
          CASE WHEN item.metadata->'location'->>'source' = 'user' OR
            ((item.metadata->'location' IS NULL OR item.metadata->'location' = 'null'::jsonb) AND EXISTS (
              SELECT 1 FROM media_metadata_history history
              WHERE (history.owner_id,history.media_id)=(item.owner_id,item.id)
              AND history.changes->'location'->'after' = 'null'::jsonb)) THEN 'manual' END,
          CASE WHEN (${validLocation('item')})
            AND (geo.media_id IS NULL OR geo.status = 'pending') THEN 'pending' END
        ], NULL) AS statuses
      FROM media item LEFT JOIN processing_jobs job ON (job.owner_id,job.media_id)=(item.owner_id,item.id)
      LEFT JOIN media_geocodes geo ON (geo.owner_id,geo.media_id)=(item.owner_id,item.id)
        AND geo.point=(${locationPoint('item')})
      LEFT JOIN LATERAL (
        SELECT bool_or(origin.metadata->'invalidLocationSources' IS NOT NULL OR
          CASE WHEN jsonb_typeof(origin.private_tags->'exif'->'Composite:GPSLatitude')='number'
            THEN abs((origin.private_tags->'exif'->>'Composite:GPSLatitude')::numeric)>90 ELSE false END OR
          CASE WHEN jsonb_typeof(origin.private_tags->'exif'->'Composite:GPSLongitude')='number'
            THEN abs((origin.private_tags->'exif'->>'Composite:GPSLongitude')::numeric)>180 ELSE false END) AS invalid,
          bool_or(origin.metadata->'conflicts' ? 'location') OR
            max((origin.metadata->'location'->>'latitude')::numeric)-min((origin.metadata->'location'->>'latitude')::numeric)>0.00001 OR
            max((origin.metadata->'location'->>'longitude')::numeric)-min((origin.metadata->'location'->>'longitude')::numeric)>0.00001 AS conflicting
        FROM media_sources origin WHERE (origin.owner_id,origin.media_id)=(item.owner_id,item.id)
      ) source ON true
      WHERE item.owner_id=$1 AND ($2::uuid IS NULL OR item.id>$2) AND item.trashed_at IS NULL
        AND item.contribution_state='published' AND item.metadata->>'kind'='photo'
    ) SELECT id,title,ready,statuses FROM entries
      WHERE $3::text IS NULL OR $3 = ANY(statuses) ORDER BY id LIMIT 37`,
    [owner, query.after ?? null, query.status ?? null],
  );
  const items = rows.slice(0, 36);
  return {
    items,
    next: rows.length > items.length ? (items.at(-1)?.id ?? null) : null,
  };
}

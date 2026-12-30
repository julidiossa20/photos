import type { DataSource } from 'typeorm';
import { libraryVisibility } from './timeline.js';

export async function reviewSuggestions(
  db: DataSource,
  owner: string,
  after?: string,
) {
  // Bound candidate comparisons to neighbours in two independent hash orders.
  return db.query(
    `WITH batch AS MATERIALIZED (
      SELECT item.id, item.metadata->>'originalName' AS name,
        item.metadata->'capturedAt'->>'instant' AS taken,
        item.metadata->>'width' AS width, item.metadata->>'height' AS height, object.size_bytes::float8 AS bytes,
        job.photo_hash AS hash,job.focus_score AS focus,job.exposure_score AS exposure,
        (item.metadata->>'width')::bigint*(item.metadata->>'height')::bigint AS pixels,
        item.metadata->>'kind'='photo' AS photo,
        item.metadata->'camera'->>'model' AS camera,
        job.analysis_after>now() AND job.focus_score IS NULL AS postponed,
        (item.metadata->>'width')::int AS w, (item.metadata->>'height')::int AS h
      FROM media item JOIN media_objects object USING(owner_id,sha256) LEFT JOIN public.processing_jobs job
        ON (job.owner_id,job.media_id)=(item.owner_id,item.id) AND job.status='ready'
      WHERE item.owner_id=$1 AND ${libraryVisibility}
        AND ($2::uuid IS NULL OR item.id > $2)
      ORDER BY item.id LIMIT 200
    ), candidates AS (
      SELECT *, lag(id) OVER (ORDER BY hash,id) AS previous,
        lag(id) OVER (ORDER BY reverse(hash::text),id) AS alternate,
        lag(id) OVER (ORDER BY taken,id) AS adjacent
      FROM batch WHERE hash IS NOT NULL
    ), pairs AS (
      SELECT DISTINCT a.id, b.id AS other, bit_count(a.hash # b.hash) AS distance,
        a.width <> b.width OR a.height <> b.height OR a.bytes<>b.bytes AS resized,
        abs(extract(epoch FROM a.taken::timestamptz - b.taken::timestamptz)) <= 5 AS burst
      FROM candidates a JOIN batch b ON b.id IN (a.previous,a.alternate,a.adjacent)
    )
    SELECT batch.id, batch.name, batch.postponed,batch.photo,batch.width,batch.height,batch.bytes,batch.taken, origins.total, batch.focus, batch.exposure,batch.pixels::float8,
      batch.focus<35 AND batch.exposure>0.6 AS blurry,
      EXISTS(SELECT FROM public.suggestion_reviews r WHERE r.owner_id=$1 AND r.media_id=batch.id AND r.partner=batch.id) AS reviewed,
      batch.photo AND (batch.name ~* '(screenshot|screen shot|captura[ _-]de[ _-]pantalla)' OR
       (batch.camera IS NULL AND batch.taken IS NULL AND least(batch.w,batch.h) IN (720,1080,1170,1284,1440)
        AND greatest(batch.w,batch.h) BETWEEN least(batch.w,batch.h)*1.95 AND least(batch.w,batch.h)*2.3
        AND batch.name ~* '(screen|captura|screencap|pantalla|display)')) AS screenshot,
      batch.photo AND batch.name ~* '(^|[^a-z])memes?([^a-z]|$)' AS meme,
      coalesce((SELECT json_agg(json_build_object('id',other,'burst',burst,
        'version',resized AND distance <= 2)) FROM pairs
        WHERE pairs.id=batch.id AND distance <= 6 AND NOT EXISTS (SELECT FROM public.suggestion_reviews r WHERE r.owner_id=$1 AND r.media_id=least(pairs.id,pairs.other) AND r.partner=greatest(pairs.id,pairs.other))),'[]') AS matches
    FROM batch CROSS JOIN LATERAL (
      SELECT count(*)::int AS total FROM media_sources source
      WHERE source.owner_id=$1 AND source.media_id=batch.id
    ) origins ORDER BY batch.id`,
    [owner, after ?? null],
  );
}

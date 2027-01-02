import { createHash } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { libraryVisibility } from './timeline.js';

export async function reviewSuggestions(
  db: DataSource,
  owner: string,
  category = 'similar',
  offset = 0,
) {
  const rows: Candidate[] = await db.query(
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
    )
    SELECT batch.hash::text,batch.id, batch.name, batch.postponed,batch.photo,batch.width,batch.height,batch.bytes,batch.taken, origins.total, batch.focus, batch.exposure,batch.pixels::float8,
      batch.focus<35 AND batch.exposure>0.6 AS blurry,
      batch.photo AND (batch.name ~* '(screenshot|screen shot|captura[ _-]de[ _-]pantalla)' OR
       (batch.camera IS NULL AND batch.taken IS NULL AND least(batch.w,batch.h) IN (720,1080,1170,1284,1440)
        AND greatest(batch.w,batch.h) BETWEEN least(batch.w,batch.h)*1.95 AND least(batch.w,batch.h)*2.3
        AND batch.name ~* '(screen|captura|screencap|pantalla|display)')) AS screenshot,
      batch.photo AND batch.name ~* '(^|[^a-z])memes?([^a-z]|$)' AS meme,
      EXISTS(SELECT FROM public.similarity_queue q WHERE q.media_id=batch.id) AS pending
    FROM batch CROSS JOIN LATERAL (
      SELECT count(*)::int AS total FROM media_sources source
      WHERE source.owner_id=$1 AND source.media_id=batch.id
    ) origins ORDER BY batch.id`,
    [owner],
  );

  const links: Edge[] = await db.query(
    'SELECT a,b,distance FROM public.similarity_links WHERE owner_id=$1',
    [owner],
  );
  const reviews: { category: string; signature: string }[] = await db.query(
    'SELECT category,signature FROM public.library_decisions WHERE owner_id=$1',
    [owner],
  );
  return groupSuggestions(
    rows,
    links,
    new Set(reviews.map((row) => row.category + row.signature)),
    category,
    offset,
  );
}

type Candidate = {
  id: string;
  name: string | null;
  photo: boolean;
  total: number;
  hash: string | null;
  focus: number | null;
  taken: string | null;
  pixels: number | null;
  bytes: number;
  blurry: boolean;
  screenshot: boolean;
  meme: boolean;
  pending: boolean;
  postponed: boolean;
};
type Edge = { a: string; b: string; distance: number };

function components(ids: string[], edges: Edge[]) {
  const parent = new Map<string, string>();
  function root(id: string): string {
    let current = id;
    while (parent.has(current)) current = parent.get(current) as string;
    if (id !== current) parent.set(id, current);
    return current;
  }
  for (const { a, b } of edges) {
    const x = root(a),
      y = root(b);
    if (x !== y) parent.set(x, y);
  }
  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const key = root(id);
    const group = groups.get(key);
    if (group) group.push(id);
    else groups.set(key, [id]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

export function groupSuggestions(
  items: Candidate[],
  links: Edge[],
  reviews: Set<string>,
  category: string,
  offset: number,
) {
  const rows = new Map(items.map((item) => [item.id, item]));
  const photos = items.filter((item) => item.photo);
  // Deterministic ordering keeps a review valid across worker runs.
  photos.sort(
    (a, b) =>
      (a.taken ?? '').localeCompare(b.taken ?? '') || a.id.localeCompare(b.id),
  );
  const byHash = new Map<string, string>();
  const edges = links.filter((link) => rows.has(link.a) && rows.has(link.b));
  for (const photo of photos) {
    if (!photo.hash) continue;
    const previous = byHash.get(photo.hash);
    if (previous) edges.push({ a: previous, b: photo.id, distance: 0 });
    byHash.set(photo.hash, photo.id);
  }
  const ids = photos.map((row) => row.id);
  const single = (list: Candidate[]) => list.map((row) => [row.id]);
  const categories: Record<string, string[][]> = {
    duplicate: single(items.filter((item) => item.total > 1)),
    similar: components(ids, edges),
    burst: components(
      ids,
      edges.filter(
        ({ a, b }) =>
          Math.abs(
            Date.parse(rows.get(a)?.taken ?? '') -
              Date.parse(rows.get(b)?.taken ?? ''),
          ) <= 5000,
      ),
    ),
    version: components(
      ids,
      edges.filter(
        ({ a, b, distance }) =>
          distance <= 2 &&
          (rows.get(a)?.pixels !== rows.get(b)?.pixels ||
            rows.get(a)?.bytes !== rows.get(b)?.bytes),
      ),
    ),
    screenshot: single(photos.filter((item) => item.screenshot)),
    blurry: single(photos.filter((item) => item.blurry)),
    meme: single(photos.filter((item) => item.meme)),
  };
  const counts: Record<string, number> = {};
  const groups: { signature: string; members: Candidate[] }[] = [];
  for (const [key, sets] of Object.entries(categories)) {
    let count = 0;
    for (const set of sets) {
      set.sort();
      const signature = createHash('sha256')
        .update(
          set.join(',') +
            (key === 'duplicate' ? `:${rows.get(set[0] ?? '')?.total}` : ''),
        )
        .digest('hex');
      if (reviews.has(key + signature)) continue;
      if (key === category && count >= offset && count < offset + 10)
        groups.push({
          signature,
          members: set.map((id) => rows.get(id) as Candidate),
        });
      count++;
    }
    counts[key] = count;
  }
  return {
    counts,
    groups,
    photos: photos.length,
    measured: photos.filter((row) => row.focus !== null && !row.pending).length,
    delayed: photos.filter((row) => row.postponed).length,
  };
}

import assert from 'node:assert/strict';
import { makeDataSource } from '../src/database/data-source.js';
import { listMedia } from '../src/modules/media/catalog.js';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'about:blank');
if (
  process.env.METADATA_TEST_TOOLS !== '1' ||
  url.hostname !== 'db-test' ||
  url.pathname !== '/photos_test'
)
  throw new Error(
    'Ejecuta la medición después del ensayo aislado de restauración.',
  );
url.pathname = '/photos_restore';
const db = await makeDataSource({
  DATABASE_URL: url.toString(),
  DB_POOL_MAX: 2,
}).initialize();

async function latency(operation: () => Promise<unknown>) {
  await operation();
  const samples = [];
  for (let index = 0; index < 15; index++) {
    const start = performance.now();
    await operation();
    samples.push(performance.now() - start);
  }
  samples.sort((left, right) => left - right);
  return {
    medianMs: Number(samples[7]?.toFixed(2)),
    p95Ms: Number(samples[14]?.toFixed(2)),
  };
}

try {
  const [fixture] = await db.query(
    `SELECT item.owner_id, item.metadata FROM media item JOIN libraries library
      ON library.id = item.owner_id WHERE library.personal_owner IS NULL
      AND item.metadata->>'kind' = 'photo' LIMIT 1`,
  );
  assert.ok(fixture, 'Falta la biblioteca sintética restaurada.');
  const [count] = await db.query(
    'SELECT count(*)::integer AS total FROM media WHERE owner_id = $1',
    [fixture.owner_id],
  );
  assert.equal(
    count.total,
    2,
    'Se requiere una restauración nueva para medir.',
  );
  let inserted = 0;
  for (const size of [1000, 10000, 100000]) {
    while (inserted < size - 2) {
      const last = Math.min(inserted + 5000, size - 2);
      await db.query(
        `WITH numbers AS MATERIALIZED (
        SELECT gen_random_uuid() AS id, lpad(to_hex(n), 64, '0') AS sha, n
        FROM generate_series($2::integer, $3::integer) n
      ), objects AS (
        INSERT INTO media_objects (owner_id, sha256, size_bytes, mime)
        SELECT $1, sha, 256, 'image/png' FROM numbers RETURNING sha256
      ), items AS (
        INSERT INTO media (id, owner_id, sha256, sort_at, metadata, snapshot_pending)
        SELECT numbers.id, $1, sha, timestamptz '2025-01-01 12:00Z' + (n / 3) * interval '1 second',
          $4::jsonb || jsonb_build_object('id', numbers.id, 'title',
            CASE WHEN n % 10 = 0 THEN 'prado' ELSE 'jardin' END), false
        FROM numbers JOIN objects ON objects.sha256 = numbers.sha RETURNING id
      ) INSERT INTO processing_jobs (media_id, owner_id, status)
        SELECT id, $1, 'ready' FROM items`,
        [fixture.owner_id, inserted + 1, last, fixture.metadata],
      );
      inserted = last;
    }
    await db.query(
      'ANALYZE media; ANALYZE media_objects; ANALYZE processing_jobs',
    );
    const catalog = await latency(() => listMedia(db, fixture.owner_id, 50));
    const search = await latency(() =>
      listMedia(db, fixture.owner_id, 50, undefined, 'library', undefined, {
        q: 'prado',
      }),
    );
    console.log(JSON.stringify({ size, catalog, search }));
  }
  const plan: { 'QUERY PLAN': string }[] = await db.query(
    `EXPLAIN (ANALYZE, BUFFERS) SELECT item.id FROM media item
      JOIN media_objects original USING (owner_id, sha256)
      JOIN processing_jobs job ON job.media_id = item.id AND job.owner_id = item.owner_id
      WHERE item.owner_id = $1 AND item.trashed_at IS NULL
      AND (item.metadata->>'archived') IS DISTINCT FROM 'true'
      ORDER BY item.sort_at DESC, item.id DESC LIMIT 51`,
    [fixture.owner_id],
  );
  console.log(plan.map((row) => row['QUERY PLAN']).join('\n'));
} finally {
  await db.destroy();
}

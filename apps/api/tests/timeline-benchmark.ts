import { randomUUID } from 'node:crypto';
import { makeDataSource } from '../src/database/data-source.js';
import { listMedia } from '../src/modules/media/catalog.js';
import {
  captureMonthSql,
  captureTimeSql,
  libraryVisibility,
  summarizeMediaTimeline,
} from '../src/modules/media/timeline.js';
import { migrateTestDatabase } from './migrate-test-db.js';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'about:blank');
if (
  process.env.METADATA_TEST_TOOLS !== '1' ||
  url.hostname !== 'db-test' ||
  url.pathname !== '/photos_test'
)
  throw new Error(
    'Ejecuta la medición con db-test en un proyecto Compose aislado.',
  );

const db = await makeDataSource({
  DATABASE_URL: url.toString(),
  DB_POOL_MAX: 2,
}).initialize();
const owner = randomUUID();

async function latency(operation: () => Promise<unknown>) {
  await operation();
  const samples = [];
  for (let sample = 0; sample < 15; sample++) {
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

async function measure(size: number) {
  const summary = await summarizeMediaTimeline(db, owner);
  const jump = () =>
    listMedia(
      db,
      owner,
      24,
      undefined,
      'library',
      undefined,
      {},
      undefined,
      '2008-03',
    );
  const overview = () =>
    listMedia(
      db,
      owner,
      24,
      undefined,
      'library',
      undefined,
      {},
      undefined,
      'all',
    );
  return {
    size,
    periods: summary.months.length,
    photosInJump: (await jump()).items.length,
    summaryBytes: Buffer.byteLength(JSON.stringify(summary)),
    summary: await latency(() => summarizeMediaTimeline(db, owner)),
    jump: await latency(jump),
    overview: await latency(overview),
  };
}

async function explain(period?: string) {
  const rows: { 'QUERY PLAN': unknown }[] = await db.query(
    `EXPLAIN (ANALYZE, BUFFERS) SELECT item.id FROM media item
     WHERE item.owner_id = $1 AND ${libraryVisibility}
     ${period ? `AND ${captureMonthSql} = $2` : ''}
     ORDER BY ${period ? '' : `${captureMonthSql} DESC,`} ${captureTimeSql} DESC, item.sort_at DESC, item.id DESC LIMIT 25`,
    period ? [owner, period] : [owner],
  );
  console.log(rows.map((row) => row['QUERY PLAN']).join('\n'));
}

try {
  await migrateTestDatabase(db);
  await db.query(
    "INSERT INTO users (id, email, name, password_hash) VALUES ($1, $2, 'Pruebas de cronología', 'synthetic-only')",
    [owner, `${owner}@example.test`],
  );
  let previous = 0;
  for (const size of [1000, 10000, 50000, 100000]) {
    for (let start = previous + 1; start <= size; start += 5000) {
      await db.query(
        `WITH samples AS MATERIALIZED (
        SELECT gen_random_uuid() AS id, lpad(to_hex(n), 64, '0') AS sha, n,
          timestamp '2008-03-01 12:00' + (n % 226) * interval '1 month' AS captured
        FROM generate_series($2::integer, $3::integer) n
      ), objects AS (
        INSERT INTO media_objects (owner_id, sha256, size_bytes, mime)
        SELECT $1, sha, 256, 'image/png' FROM samples RETURNING sha256
      ), items AS (
        INSERT INTO media (id, owner_id, sha256, sort_at, metadata, snapshot_pending, trashed_at)
        SELECT samples.id, $1, sha, captured AT TIME ZONE 'UTC',
          jsonb_build_object('kind', 'photo', 'originalName', 'Foto sintética.png', 'archived', n % 23 = 0,
            'capturedAt', CASE WHEN n % 13 <> 0 THEN jsonb_build_object('localTime', to_char(captured, 'YYYY-MM-DD"T"HH24:MI:SS')) END),
          false, CASE WHEN n % 31 = 0 THEN now() END
        FROM samples JOIN objects ON objects.sha256 = samples.sha RETURNING id
      ) INSERT INTO processing_jobs (media_id, owner_id, status)
        SELECT id, $1, 'ready' FROM items`,
        [owner, start, Math.min(start + 4999, size)],
      );
    }
    previous = size;
    await db.query(
      'ANALYZE media; ANALYZE media_objects; ANALYZE processing_jobs',
    );
    console.log(JSON.stringify(await measure(size)));
  }
  await explain('2008-03');
  await explain();
} finally {
  await db.destroy();
}

import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { Express } from 'express';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { type Config, readConfig } from '../src/config/env.js';
import { makeDataSource } from '../src/database/data-source.js';
import { Initial1760000000000 } from '../src/database/migrations/1760000000000-initial.js';
import { MediaCatalog1760000001000 } from '../src/database/migrations/1760000001000-media-catalog.js';
import { Albums1760000005000 } from '../src/database/migrations/1760000005000-albums.js';
import { AlbumFolders1760000013000 } from '../src/database/migrations/1760000013000-album-folders.js';
import {
  exportLibrary,
  verifyLibraryExport,
} from '../src/modules/backup/library.js';
import { importLooseFiles } from '../src/modules/imports/loose-files.js';
import { importTakeout } from '../src/modules/imports/takeout-import.js';
import { registerOriginal } from '../src/modules/media/catalog.js';
import { reconcileMetadataSnapshots } from '../src/modules/media/snapshots.js';
import { extractMetadata } from '../src/modules/metadata/extract.js';
import {
  completeProcessing,
  processNext,
} from '../src/modules/processing/worker.js';
import { inspectLibraryStorage } from '../src/modules/storage/reconcile.js';
import {
  initializeVolume,
  type StorageSettings,
} from '../src/modules/storage/volume.js';
import { migrateTestDatabase } from './migrate-test-db.js';

const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAANSURBVBhXY2Bg+P8fAAMCAf/Jsq3uAAAAAElFTkSuQmCC',
  'base64',
);
const alternate = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=',
  'base64',
);
const url = process.env.TEST_DATABASE_URL;
const prefix = '/api/v1';
const origin = 'http://localhost:5173';
const csrf = { Origin: origin, 'X-CSRF-Protection': '1' };
let db: DataSource;
let app: Express;
let config: Config;
let storage: StorageSettings;

async function account(email = `${randomUUID()}@example.test`) {
  const agent = request.agent(app);
  const credentials = {
    email,
    password: 'passphrase-test-only',
  };
  await agent
    .post(`${prefix}/auth/web/register`)
    .set(csrf)
    .send({ ...credentials, name: 'Prueba multimedia' })
    .expect(204);
  await agent
    .post(`${prefix}/auth/web/login`)
    .set(csrf)
    .send(credentials)
    .expect(204);
  const profile = await agent.get(`${prefix}/users/me`).expect(200);
  return { agent, credentials, id: profile.body.id as string };
}

function register(ownerId: string, sourceKey: string, data = image) {
  return registerOriginal(db, storage, {
    ownerId,
    sourceKey,
    originalName: 'mismo-nombre.png',
    input: Readable.from([data]),
    expectedBytes: data.length,
    takeout: { geoData: { latitude: 0, longitude: 2 } },
  });
}

describe.skipIf(!url || process.env.METADATA_TEST_TOOLS !== '1')(
  'Catálogo multimedia con PostgreSQL',
  () => {
    beforeAll(async () => {
      if (!url || new URL(url).pathname !== '/photos_test')
        throw new Error('El catálogo requiere PostgreSQL dedicado a pruebas.');
      const root = await mkdtemp(
        join(await realpath(tmpdir()), 'photos-catalog-'),
      );
      storage = { root, volumeId: randomUUID(), maxBytes: 1024 };
      await initializeVolume(storage);
      config = readConfig({
        NODE_ENV: 'test',
        DATABASE_URL: url,
        WEB_ORIGINS: origin,
        LOG_LEVEL: 'silent',
        JWT_SECRET: randomBytes(32).toString('base64url'),
        MEDIA_ROOT: root,
        MEDIA_VOLUME_ID: storage.volumeId,
        MEDIA_MAX_BYTES: String(storage.maxBytes),
      });
      db = await makeDataSource(config).initialize();
      await migrateTestDatabase(db);
    });
    beforeEach(() => {
      app = createApp(config, db).app;
    });
    afterAll(async () => {
      if (db?.isInitialized) await db.destroy();
      if (storage) await rm(storage.root, { recursive: true, force: true });
    });

    it('resume solo los periodos autorizados y pagina por fecha local, instante e id', async () => {
      const owner = await account();
      const other = await account();
      async function seed(
        ownerId: string,
        instant: string | null,
        localTime: string | null,
        options: {
          archived?: boolean;
          trashed?: boolean;
          ready?: boolean;
        } = {},
      ) {
        const id = randomUUID();
        const hash = id.replaceAll('-', '').padEnd(64, '0');
        await db.query(
          "INSERT INTO media_objects (owner_id, sha256, size_bytes, mime) VALUES ($1, $2, 1, 'image/png')",
          [ownerId, hash],
        );
        await db.query(
          `INSERT INTO media (id, owner_id, sha256, sort_at, metadata, trashed_at, snapshot_pending)
           VALUES ($1, $2, $3, $4, $5, CASE WHEN $6 THEN now() END, false)`,
          [
            id,
            ownerId,
            hash,
            instant ?? '2026-12-31T12:00:00Z',
            {
              capturedAt: instant || localTime ? { instant, localTime } : null,
              kind: 'photo',
              originalName: 'Sintética.png',
              archived: options.archived ?? false,
            },
            options.trashed ?? false,
          ],
        );
        await db.query(
          'INSERT INTO processing_jobs (media_id, owner_id, status) VALUES ($1, $2, $3)',
          [id, ownerId, options.ready ? 'ready' : 'pending'],
        );
        return id;
      }

      const latest = await seed(
        owner.id,
        '2027-01-01T04:30:00Z',
        '2026-12-31T23:30:00',
        { ready: true },
      );
      const old = await seed(owner.id, '2008-03-01T00:30:00Z', null);
      const tied = await seed(owner.id, '2008-03-01T00:30:00Z', null);
      const localOnly = await seed(owner.id, null, '2010-04-04T20:30:00');
      const undated = await seed(owner.id, null, null);
      const anotherUndated = await seed(owner.id, null, null);
      const oldLocal = await seed(owner.id, null, '2008-03-01T00:15:00');
      await seed(owner.id, '2009-01-01T00:00:00Z', null, { archived: true });
      await seed(owner.id, '2011-01-01T00:00:00Z', null, { trashed: true });
      await seed(other.id, '2012-01-01T00:00:00Z', null, { ready: true });
      const path = `${prefix}/media`;
      await request(app).get(`${path}/timeline`).expect(401);
      const { body: timeline } = await owner.agent
        .get(`${path}/timeline`)
        .expect(200);
      expect(timeline).toEqual({
        months: [
          { period: '2026-12', count: 1, coverId: latest },
          { period: '2010-04', count: 1, coverId: null },
          { period: '2008-03', count: 3, coverId: null },
        ],
        undated: 2,
      });
      const { body: jump } = await owner.agent
        .get(path)
        .query({ timeline: '2008-03', limit: 1 })
        .expect(200);
      const { body: next } = await owner.agent
        .get(path)
        .query({
          timeline: '2008-03',
          limit: 1,
          sortAt: jump.nextCursor.sortAt,
          cursorId: jump.nextCursor.id,
          cursorCapture: jump.nextCursor.captureTime,
        })
        .expect(200);
      expect([jump.items[0].id, next.items[0].id]).toEqual(
        [old, tied].sort().reverse(),
      );
      const { body: all } = await owner.agent
        .get(path)
        .query({ timeline: 'all', limit: 1 })
        .expect(200);
      expect(all.items[0].id).toBe(latest);
      expect(all.nextCursor.period).toBe('2026-12');
      const cursor = {
        timeline: 'all',
        sortAt: all.nextCursor.sortAt,
        cursorId: all.nextCursor.id,
        cursorCapture: all.nextCursor.captureTime,
      };
      await owner.agent.get(path).query(cursor).expect(400);
      const { body: remaining } = await owner.agent
        .get(path)
        .query({ ...cursor, cursorPeriod: all.nextCursor.period })
        .expect(200);
      expect(remaining.items.map((row: { id: string }) => row.id)).toEqual([
        localOnly,
        ...[old, tied].sort().reverse(),
        oldLocal,
        ...[undated, anotherUndated].sort().reverse(),
      ]);
      const { body: unknown } = await owner.agent
        .get(path)
        .query({ timeline: 'unknown', limit: 1 })
        .expect(200);
      expect(unknown.nextCursor.captureTime).toBe('');
      const { body: unknownPage } = await owner.agent
        .get(path)
        .query({
          timeline: 'unknown',
          limit: 1,
          sortAt: unknown.nextCursor.sortAt,
          cursorId: unknown.nextCursor.id,
          cursorCapture: '',
        })
        .expect(200);
      expect([unknown.items[0].id, unknownPage.items[0].id]).toEqual(
        [undated, anotherUndated].sort().reverse(),
      );
      const { body: hidden } = await other.agent
        .get(path)
        .query({ timeline: '2026-12' })
        .expect(200);
      expect(hidden.items).toEqual([]);
      await owner.agent
        .get(path)
        .query({ timeline: '2008-03', view: 'archive' })
        .expect(400);
      const corrected = await register(owner.id, 'timeline-corrected');
      await owner.agent
        .patch(`${path}/${corrected.id}`)
        .set(csrf)
        .send({ capturedAt: '2007-01-02T03:04:05.000Z' })
        .expect(200);
      const correctedTimeline = await owner.agent
        .get(`${path}/timeline`)
        .expect(200);
      expect(correctedTimeline.body.months.at(-1)).toMatchObject({
        period: '2007-01',
        count: 1,
      });
    });

    it('permite al dueño revisar e importar una carpeta Takeout desde HTTP', async () => {
      const email = `${randomUUID()}@example.test`;
      const inbox = join(storage.root, 'test-inbox');
      const photos = join(
        inbox,
        'Takeout',
        'Google\u00a0Fotos',
        'Fotos de 2020',
      );
      await mkdir(photos, { recursive: true });
      await writeFile(join(photos, 'muestra.png'), image);
      await writeFile(
        join(photos, 'muestra.png.supplemental-metadata.json'),
        JSON.stringify({
          title: 'muestra.png',
          photoTakenTime: { timestamp: '1600000000' },
        }),
      );
      app = createApp(
        { ...config, TAKEOUT_INBOX: inbox, TAKEOUT_INBOX_OWNER: email },
        db,
      ).app;
      const owner = await account(email);
      const other = await account();
      const path = `${prefix}/takeout`;
      const list = await owner.agent.get(path).expect(200);
      expect(list.body.sources).toEqual([
        expect.objectContaining({ name: 'Takeout', kind: 'folder' }),
      ]);
      const selection = { sources: [list.body.sources[0].id] };
      const hidden = await other.agent.get(path).expect(200);
      expect(hidden.body).toMatchObject({ available: false, sources: [] });
      await other.agent
        .post(`${path}/start`)
        .set(csrf)
        .send(selection)
        .expect(403);
      await owner.agent.post(`${path}/preview`).send(selection).expect(403);
      const preview = await owner.agent
        .post(`${path}/preview`)
        .set(csrf)
        .send(selection)
        .expect(200);
      expect(preview.body).toMatchObject({ photos: 1, videos: 0, matched: 1 });
      await owner.agent
        .post(`${path}/start`)
        .set(csrf)
        .send(selection)
        .expect(202);
      await expect
        .poll(
          async () => {
            const status = await owner.agent.get(path).expect(200);
            return status.body.active;
          },
          { timeout: 5000 },
        )
        .toEqual({ status: 'finished', completed: 1, total: 1 });
      const result = await owner.agent.get(`${prefix}/media`).expect(200);
      expect(result.body.items).toMatchObject([
        { originalName: 'muestra.png', capturedAt: '2020-09-13T12:26:40.000Z' },
      ]);
      expect(await readFile(join(photos, 'muestra.png'))).toEqual(image);
    });

    it('recibe una carpeta del navegador, conserva el JSON y aísla el progreso', async () => {
      const owner = await account();
      const other = await account();
      const path = `${prefix}/takeout`;
      const field = (name: string) => `file:${encodeURIComponent(name)}`;
      const photo = 'Takeout/Google\u00a0Fotos/Viaje/foto.png';
      await owner.agent
        .post(`${path}/folder`)
        .set(csrf)
        .attach(field('../foto.png'), image, 'foto.png')
        .expect(422);
      await owner.agent
        .post(`${path}/folder`)
        .attach(field(photo), image, 'foto.png')
        .expect(403);
      await owner.agent
        .post(`${path}/folder`)
        .set(csrf)
        .attach(field(photo), image, 'foto.png')
        .attach(
          field(`${photo}.supplemental-metadata.json`),
          Buffer.from(
            JSON.stringify({
              title: 'foto.png',
              photoTakenTime: { timestamp: '1600000000' },
            }),
          ),
          'foto.json',
        )
        .expect(202);
      await expect
        .poll(
          async () => (await owner.agent.get(path).expect(200)).body.active,
          { timeout: 5000 },
        )
        .toEqual({ status: 'finished', completed: 1, total: 1 });
      expect((await other.agent.get(path).expect(200)).body.active).toBeNull();
      const original = await owner.agent.get(`${prefix}/media`).expect(200);
      expect(original.body.items).toMatchObject([
        { originalName: 'foto.png', capturedAt: '2020-09-13T12:26:40.000Z' },
      ]);
      const origins = await owner.agent
        .get(`${prefix}/albums/origins`)
        .expect(200);
      expect(origins.body).toMatchObject([{ folder: 'Viaje', count: 1 }]);
    });

    it('expone y reintenta una carpeta íntegra al recrear la API y conserva la propiedad', async () => {
      const owner = await account();
      const other = await account();
      const id = randomUUID();
      const directory = join(storage.root, 'imports', id);
      await mkdir(directory, { recursive: true });
      await writeFile(join(directory, 'fixture'), image);
      await writeFile(
        join(directory, 'files.ndjson'),
        `${JSON.stringify({
          path: 'Takeout/Google Fotos/Viaje/foto.png',
          name: 'fixture',
          size: image.length,
          hash: createHash('sha256').update(image).digest('hex'),
        })}\n`,
      );
      await db.query(
        `INSERT INTO import_jobs (id, owner_id, status, summary, web_source, web_worker_pid)
          VALUES ($1, $2, 'running', '{}', '{"kind":"folder"}', 2147483647)`,
        [id, owner.id],
      );
      const fresh = request.agent(createApp(config, db).app);
      await fresh
        .post(`${prefix}/auth/web/login`)
        .set(csrf)
        .send(owner.credentials)
        .expect(204);
      const path = `${prefix}/takeout`;
      const initial = await fresh.get(path).expect(200);
      expect(initial.body.jobs).toMatchObject([
        { id, status: 'interrupted', completed: 0 },
      ]);
      const management = `${prefix}/media/management`;
      expect((await fresh.get(management).expect(200)).body.jobs).toMatchObject(
        [{ id, status: 'interrupted', completed: 0 }],
      );
      expect((await other.agent.get(management).expect(200)).body.jobs).toEqual(
        [],
      );
      await other.agent.get(`${path}/${id}/entries`).expect(404);
      await other.agent.post(`${path}/${id}/retry`).set(csrf).expect(404);
      await fresh.post(`${path}/${id}/retry`).expect(403);
      await fresh.post(`${path}/${id}/cancel`).set(csrf).expect(204);
      expect((await fresh.get(path).expect(200)).body.jobs[0].status).toBe(
        'cancelled',
      );
      await fresh.post(`${path}/${id}/retry`).set(csrf).expect(202);
      await expect
        .poll(
          async () => (await fresh.get(path).expect(200)).body.jobs[0].status,
          { timeout: 5000 },
        )
        .toBe('finished');
      expect(
        (await fresh.get(`${path}/${id}/entries`).expect(200)).body,
      ).toMatchObject({
        items: [
          {
            status: 'finished',
            path: 'Takeout/Google Fotos/Viaje/foto.png',
            errorCode: null,
          },
        ],
        nextOffset: null,
      });
      expect(
        (await fresh.get(`${prefix}/media`).expect(200)).body.items,
      ).toHaveLength(1);
    });

    it('sube un vídeo MP4 y entrega su original con Range', async () => {
      const owner = await account();
      const fixture = join(storage.root, 'web-upload.mp4');
      execFileSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-f',
          'lavfi',
          '-i',
          'color=s=32x32:r=1',
          '-t',
          '1',
          '-c:v',
          'libx264',
          '-threads',
          '1',
          fixture,
        ],
        { timeout: 10_000 },
      );
      const video = await readFile(fixture);
      expect(video.length).toBeGreaterThan(1024);
      const headers = {
        ...csrf,
        'X-Photos-Filename': 'muestra.mp4',
        'X-Photos-Upload-Id': randomUUID(),
        'X-Photos-Size': String(video.length),
      };
      const upload = await owner.agent
        .post(`${prefix}/media/upload`)
        .set(headers)
        .type('application/octet-stream')
        .send(video)
        .expect(413);
      expect(upload.body.error.code).toBe('MEDIA_TOO_LARGE');
      app = createApp({ ...config, MEDIA_MAX_BYTES: 1024 * 1024 }, db).app;
      const uploader = await account();
      const created = await uploader.agent
        .post(`${prefix}/media/upload`)
        .set(headers)
        .type('application/octet-stream')
        .send(video)
        .expect(201);
      const original = await uploader.agent
        .get(`${prefix}/media/${created.body.id}/original`)
        .set('Range', 'bytes=0-31')
        .expect(206);
      expect(original.headers['content-type']).toMatch(/^video\/mp4/);
      expect(original.headers['content-range']).toBe(
        `bytes 0-31/${video.length}`,
      );
    });

    it('exporta una copia privada con relaciones y detecta un original dañado', async () => {
      const owner = await account();
      const other = await account();
      const { id } = await register(owner.id, 'backup');
      await register(other.id, 'private-other', alternate);
      const albumId = randomUUID();
      await db.query(
        'INSERT INTO albums (id, owner_id, name, cover_id) VALUES ($1, $2, $3, $4)',
        [albumId, owner.id, 'Álbum sintético', id],
      );
      await db.query(
        'INSERT INTO album_media (owner_id, album_id, media_id) VALUES ($1, $2, $3)',
        [owner.id, albumId, id],
      );
      const parent = await mkdtemp(
        join(await realpath(tmpdir()), 'photos-backup-'),
      );
      const destination = join(parent, 'export');
      try {
        expect(await exportLibrary(db, storage, owner.id, destination)).toEqual(
          { files: 3 },
        );
        expect(await verifyLibraryExport(destination)).toEqual({ files: 3 });
        const catalog = await readFile(
          join(destination, 'catalog.ndjson'),
          'utf8',
        );
        expect(catalog).toContain(albumId);
        expect(catalog).not.toContain('private-other');
        const original = join(
          destination,
          'originals',
          createHash('sha256').update(image).digest('hex'),
        );
        expect(await readFile(original)).toEqual(image);
        await writeFile(original, alternate);
        await expect(verifyLibraryExport(destination)).rejects.toThrow(
          'archivo dañado',
        );
      } finally {
        await rm(parent, { recursive: true, force: true });
      }
    });

    it('aplica la cuota bajo concurrencia y acepta originales ya contabilizados', async () => {
      const { id } = await account();
      function put(key: string, data: Buffer) {
        return registerOriginal(
          db,
          { ...storage, quotaBytes: image.length },
          {
            ownerId: id,
            sourceKey: key,
            originalName: 'cuota.png',
            input: Readable.from([data]),
          },
        );
      }
      const results = await Promise.allSettled([
        put('a', image),
        put('b', alternate),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const failed =
        results[0]?.status === 'rejected' ? results[0] : results[1];
      expect(failed).toMatchObject({
        status: 'rejected',
        reason: { code: 'LIBRARY_QUOTA' },
      });
      await put(
        'same-hash',
        results[0]?.status === 'fulfilled' ? image : alternate,
      );
      const originals = await db.query(
        'SELECT sha256 FROM media_objects WHERE owner_id = $1',
        [id],
      );
      expect(originals).toHaveLength(1);
    });

    it('devuelve fotos similares y posibles ráfagas solo al dueño', async () => {
      const owner = await account();
      const outsider = await account();
      const first = await register(owner.id, 'first');
      const second = await register(owner.id, 'second', alternate);
      const remote = await register(outsider.id, 'other');
      await db.query(
        "UPDATE processing_jobs SET status = 'ready', photo_hash = B'0'::bit(64) WHERE media_id = ANY($1::uuid[])",
        [[first.id, second.id, remote.id]],
      );
      await db.query(
        "UPDATE media SET metadata = jsonb_set(metadata, '{capturedAt}', jsonb_build_object('instant', '2020-01-01T10:00:00Z'::text)) WHERE id = ANY($1::uuid[])",
        [[first.id, second.id]],
      );
      const path = `${prefix}/media/${first.id}/similar`;
      const response = await owner.agent.get(path).expect(200);
      expect(response.body).toEqual({
        available: true,
        items: [
          expect.objectContaining({ id: second.id, possibleBurst: true }),
        ],
      });
      await outsider.agent.get(path).expect(404);
    });

    it('deduplica registros concurrentes dentro del propietario y aísla las apariciones', async () => {
      const first = await account();
      const second = await account();
      const [left, right] = await Promise.all([
        register(first.id, 'one'),
        register(first.id, 'two'),
      ]);
      expect(left.id).toBe(right.id);
      expect((await register(first.id, 'one')).id).toBe(left.id);
      expect((await register(second.id, 'one')).id).not.toBe(left.id);
      await expect(register(first.id, 'one', alternate)).rejects.toMatchObject({
        status: 409,
      });
      const sources: unknown[] = await db.query(
        'SELECT id FROM media_sources WHERE owner_id = $1',
        [first.id],
      );
      expect(sources).toHaveLength(2);
      const own = await first.agent
        .get(`${prefix}/media/${left.id}`)
        .expect(200);
      expect(own.body).not.toHaveProperty('location');
      await first.agent
        .get(`${prefix}/media/${left.id}/location`)
        .expect(200)
        .expect((reply) => {
          expect(reply.body).toMatchObject({ latitude: 0, longitude: 2 });
        });
      await second.agent.get(`${prefix}/media/${left.id}/location`).expect(404);
      await second.agent.get(`${prefix}/media/${left.id}`).expect(404);
      await second.agent.get(`${prefix}/media/${left.id}/original`).expect(404);
      await request(app).get(`${prefix}/media/${left.id}/original`).expect(401);
    });

    it('pagina sin repetir y devuelve bytes completos, parciales y errores de rango', async () => {
      const owner = await account();
      const original = await register(owner.id, 'full');
      await register(owner.id, 'alternate', alternate);
      const page = await owner.agent.get(`${prefix}/media?limit=1`).expect(200);
      const cursor = page.body.nextCursor;
      const next = await owner.agent
        .get(`${prefix}/media`)
        .query({ limit: 1, sortAt: cursor.sortAt, cursorId: cursor.id })
        .expect(200);
      expect(next.body.items[0].id).not.toBe(page.body.items[0].id);
      expect(next.body.nextCursor).toBeNull();
      const endpoint = `${prefix}/media/${original.id}/original`;
      const full = await owner.agent.get(endpoint).expect(200);
      expect(full.body).toEqual(image);
      const partial = await owner.agent
        .get(endpoint)
        .set('Range', 'bytes=1-4')
        .expect(206);
      expect(partial.headers['content-range']).toBe(
        `bytes 1-4/${image.length}`,
      );
      expect(partial.body).toEqual(image.subarray(1, 5));
      await owner.agent.get(endpoint).set('Range', 'bytes=9999-').expect(416);
      await owner.agent
        .head(endpoint)
        .expect(200)
        .expect('Content-Length', String(image.length));
      const snapshot = JSON.parse(
        await readFile(
          join(storage.root, 'metadata', owner.id, `${original.id}.json`),
          'utf8',
        ),
      );
      const direct = join(
        storage.root,
        'originals',
        owner.id,
        snapshot.sha256.slice(0, 2),
        snapshot.sha256,
      );
      await unlink(direct);
      await owner.agent.get(endpoint).expect(404);
    });

    it('no pierde fotografías entre cursores con precisión submilisegundo', async () => {
      const owner = await account();
      const first = await register(owner.id, 'cursor-precise-a');
      const second = await register(owner.id, 'cursor-precise-b', alternate);
      await db.query(
        `UPDATE media SET sort_at = CASE WHEN id = $1
          THEN '2025-01-01T00:00:00.000900Z'::timestamptz ELSE '2025-01-01T00:00:00.000800Z'::timestamptz END
          WHERE owner_id = $2`,
        [first.id, owner.id],
      );
      const page = await owner.agent
        .get(`${prefix}/media`)
        .query({ limit: 1 })
        .expect(200);
      expect(page.body.items[0].id).toBe(first.id);
      const next = await owner.agent
        .get(`${prefix}/media`)
        .query({
          limit: 1,
          sortAt: page.body.nextCursor.sortAt,
          cursorId: page.body.nextCursor.id,
        })
        .expect(200);
      expect(next.body.items.map((item: { id: string }) => item.id)).toEqual([
        second.id,
      ]);
    });

    it('inspecciona un original alterado y una copia JSON pendiente sin escribir', async () => {
      const owner = await account();
      const media = await register(owner.id, 'inspeccion-lectura');
      const sha = createHash('sha256').update(image).digest('hex');
      const key = `${owner.id}/${sha.slice(0, 2)}/${sha}`;
      const path = join(storage.root, 'originals', key);
      const changed = Buffer.from(image);
      const lastByte = changed.length - 1;
      changed.writeUInt8(changed.readUInt8(lastByte) ^ 1, lastByte);
      await writeFile(path, changed);
      await db.query('UPDATE media SET snapshot_pending = true WHERE id = $1', [
        media.id,
      ]);
      try {
        const result = await inspectLibraryStorage(db, storage);
        expect(result.originalHashMismatch?.examples).toContain(key);
        expect(result.pendingSnapshot?.examples).toContain(
          `${owner.id}/${media.id}.json`,
        );
        expect(await readFile(path)).toEqual(changed);
        const [item] = await db.query(
          'SELECT snapshot_pending FROM media WHERE id = $1',
          [media.id],
        );
        expect(item.snapshot_pending).toBe(true);
      } finally {
        await writeFile(path, image);
        await db.query(
          'UPDATE media SET snapshot_pending = false WHERE id = $1',
          [media.id],
        );
      }
    });

    it('reintenta el JSON cuando el original y el registro ya se confirmaron', async () => {
      const owner = await account();
      const blocked = join(storage.root, 'metadata', owner.id);
      await writeFile(blocked, 'obstáculo de prueba');
      const item = await register(owner.id, 'pending');
      expect(item.snapshotPending).toBe(true);
      await owner.agent.get(`${prefix}/media/${item.id}`).expect(200);
      await unlink(blocked);
      expect(await reconcileMetadataSnapshots(db, storage)).toEqual({
        repaired: 1,
        failed: 0,
      });
      expect(
        JSON.parse(await readFile(join(blocked, `${item.id}.json`), 'utf8')),
      ).toMatchObject({ id: item.id, schemaVersion: 1 });
      expect(await reconcileMetadataSnapshots(db, storage)).toEqual({
        repaired: 0,
        failed: 0,
      });
    });

    it('reanuda Takeout después de un fallo y conserva los bytes exactos del JSON', async () => {
      const owner = await account();
      const jobId = randomUUID();
      const folder = join(
        storage.root,
        'fixture-takeout',
        'Takeout',
        'Google\u00a0Fotos',
        'Familia de prueba',
      );
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, 'original.png'), image);
      const sidecar =
        '{\n  "title": "original.png", "photoTakenTime": { "timestamp": "1736942400" }, "unknown": true\n}\n';
      await writeFile(
        join(folder, 'original.png.supplemental-metadata.json'),
        sidecar,
      );
      const originalDirectory = join(storage.root, 'originals', owner.id);
      await writeFile(originalDirectory, 'obstáculo de prueba');
      const batch = {
        ownerId: owner.id,
        jobId,
        parts: [join(storage.root, 'fixture-takeout')],
      };
      expect(await importTakeout(db, storage, batch)).toMatchObject({
        status: 'failed',
        failed: 1,
      });
      await unlink(originalDirectory);
      expect(await importTakeout(db, storage, batch)).toMatchObject({
        status: 'finished',
        completed: 1,
      });
      expect(await importTakeout(db, storage, batch)).toMatchObject({
        status: 'finished',
        completed: 1,
      });
      const [entry] = await db.query(
        'SELECT sidecar_key, media_id FROM import_entries WHERE owner_id = $1 AND job_id = $2',
        [owner.id, jobId],
      );
      const { body: origins } = await owner.agent
        .get(`${prefix}/albums/origins`)
        .expect(200);
      expect(origins).toEqual([
        { jobId, folder: 'Familia de prueba', count: 1 },
      ]);
      await owner.agent
        .post(`${prefix}/albums/origins`)
        .set(csrf)
        .send({
          jobId,
          folder: 'Familia de prueba',
          name: 'Álbum de origen',
        })
        .expect(201)
        .expect((reply) => expect(reply.body.count).toBe(1));
      expect(
        await readFile(join(storage.root, entry.sidecar_key), 'utf8'),
      ).toBe(sidecar);
      await owner.agent
        .get(`${prefix}/media/${entry.media_id}`)
        .expect(200)
        .expect((reply) => {
          expect(reply.body.capturedAt).toBe('2025-01-15T12:00:00.000Z');
        });
    });

    it('sube bytes autenticados con CSRF, límites e idempotencia', async () => {
      const owner = await account();
      const route = `${prefix}/media/upload`;
      const headers = {
        'Content-Type': 'application/octet-stream',
        'X-Photos-Filename': encodeURIComponent('niña.png'),
        'X-Photos-Upload-Id': randomUUID(),
      };
      await request(app).post(route).set(headers).send(image).expect(401);
      await owner.agent.post(route).set(headers).send(image).expect(403);
      const first = await owner.agent
        .post(route)
        .set(csrf)
        .set(headers)
        .send(image)
        .expect(201);
      const retry = await owner.agent
        .post(route)
        .set(csrf)
        .set(headers)
        .send(image)
        .expect(201);
      expect(retry.body.id).toBe(first.body.id);
      await owner.agent
        .post(route)
        .set(csrf)
        .set(headers)
        .send(alternate)
        .expect(409);
      await owner.agent
        .post(route)
        .set(csrf)
        .set(headers)
        .send(Buffer.alloc(1025))
        .expect(413);
      await owner.agent
        .post(route)
        .set(csrf)
        .set(headers)
        .send(Buffer.alloc(20))
        .expect(422);
      await owner.agent
        .get(`${prefix}/media/${first.body.id}`)
        .expect(200)
        .expect((reply) => {
          expect(reply.body.originalName).toBe('niña.png');
        });
    });

    it('reutiliza el catálogo para varios archivos de una carpeta', async () => {
      const owner = await account();
      const folder = join(storage.root, 'fixture-loose');
      await mkdir(folder);
      await writeFile(join(folder, 'first.png'), image);
      await writeFile(join(folder, 'copy.png'), image);
      await writeFile(join(folder, 'ignore.txt'), 'fixture');
      const batch = {
        ownerId: owner.id,
        batchId: randomUUID(),
        inputs: [folder],
      };
      expect(await importLooseFiles(db, storage, batch)).toMatchObject({
        completed: 2,
        unsupported: 1,
        failed: 0,
      });
      const result = await owner.agent.get(`${prefix}/media`).expect(200);
      expect(result.body.items).toHaveLength(1);
    });

    it('impide publicar con una concesión vencida y con un token desplazado', async () => {
      const owner = await account();
      const media = await register(owner.id, 'lease-fence');
      const expired = randomUUID();
      const current = randomUUID();
      await db.query(
        `UPDATE processing_jobs SET status = 'running', lease_token = $2,
          lease_until = now() - interval '1 second' WHERE media_id = $1`,
        [media.id, expired],
      );
      const stale = {
        hash: null,
        publish: async () => {
          throw new Error('Publicación vencida');
        },
      };
      expect(await completeProcessing(db, media.id, expired, stale)).toBe(
        false,
      );
      await db.query(
        `UPDATE processing_jobs SET lease_token = $2,
          lease_until = now() + interval '1 minute' WHERE media_id = $1`,
        [media.id, current],
      );
      let publications = 0;
      const valid = {
        hash: null,
        publish: async () => {
          publications++;
        },
      };
      expect(await completeProcessing(db, media.id, current, valid)).toBe(true);
      expect(await completeProcessing(db, media.id, expired, stale)).toBe(
        false,
      );
      expect(publications).toBe(1);
    });

    it('recupera un trabajo vencido y orienta una miniatura sin modificar el original', async () => {
      const owner = await account();
      const other = await account();
      const file = join(storage.root, 'orientation-synthetic.jpg');
      execFileSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-threads',
          '1',
          '-filter_threads',
          '1',
          '-f',
          'lavfi',
          '-i',
          'color=blue:s=640x480',
          '-frames:v',
          '1',
          file,
        ],
        { timeout: 10_000 },
      );
      execFileSync(
        'exiftool',
        ['-overwrite_original', '-n', '-Orientation=6', file],
        { timeout: 10_000 },
      );
      const original = await readFile(file);
      const { id } = await registerOriginal(
        db,
        { ...storage, maxBytes: 1024 * 1024 },
        {
          ownerId: owner.id,
          sourceKey: 'processing',
          originalName: 'orientation.jpg',
          input: Readable.from([original]),
        },
      );
      const endpoint = `${prefix}/media/${id}/derivatives/thumbnail`;
      await owner.agent.get(endpoint).expect(404);
      await db.query(
        `UPDATE processing_jobs
        SET status = 'running', attempts = 1, available_at = '1900-01-01',
            lease_until = now() - interval '1 minute', lease_token = $2
        WHERE media_id = $1`,
        [id, randomUUID()],
      );
      expect(await processNext(db, storage)).toBe('ready');
      const hashes = await db.query(
        'SELECT photo_hash FROM processing_jobs WHERE media_id = $1',
        [id],
      );
      expect(hashes[0]?.photo_hash).toMatch(/^[01]{64}$/);
      const thumbnailPath = join(
        storage.root,
        'derivatives',
        owner.id,
        id,
        'thumbnail.jpg',
      );
      const { metadata } = await extractMetadata(thumbnailPath);
      expect(metadata).toMatchObject({
        width: 240,
        height: 320,
        orientation: null,
      });
      await owner.agent
        .get(endpoint)
        .expect(200)
        .expect('Content-Type', /image\/jpeg/);
      await other.agent.get(endpoint).expect(404);
      const reply = await owner.agent
        .get(`${prefix}/media/${id}/original`)
        .expect(200);
      expect(reply.body).toEqual(original);
    });

    it('edita, archiva y restaura el elemento con el original intacto', async () => {
      const owner = await account();
      const other = await account();
      const { id } = await register(owner.id, 'management-media');
      const route = `${prefix}/media/${id}`;
      await owner.agent.patch(route).send({ favorite: true }).expect(403);
      await other.agent
        .patch(route)
        .set(csrf)
        .send({ title: 'Ajeno' })
        .expect(404);
      await owner.agent
        .patch(route)
        .set(csrf)
        .send({
          title: 'Cambios de prueba',
          description: 'Descripción',
          favorite: true,
          archived: true,
          capturedAt: '2025-01-15T12:00:00Z',
        })
        .expect(200)
        .expect((reply) => {
          expect(reply.body).toMatchObject({
            title: 'Cambios de prueba',
            favorite: true,
            archived: true,
          });
        });
      const active = await owner.agent.get(`${prefix}/media`).expect(200);
      expect(active.body.items).toHaveLength(0);
      await owner.agent
        .patch(route)
        .set(csrf)
        .send({ trashed: true })
        .expect(200);
      const trash = await owner.agent
        .get(`${prefix}/media?view=trash`)
        .expect(200);
      expect(trash.body.items[0].id).toBe(id);
      await owner.agent
        .patch(route)
        .set(csrf)
        .send({ trashed: false, archived: false })
        .expect(200);
      const favorites = await owner.agent
        .get(`${prefix}/media?view=favorites`)
        .expect(200);
      expect(favorites.body.items[0]).toMatchObject({
        id,
        title: 'Cambios de prueba',
        trashedAt: null,
      });
      const filtered = await owner.agent
        .get(`${prefix}/media`)
        .query({
          view: 'favorites',
          q: 'Cambios',
          kind: 'photo',
          location: 'yes',
          from: '2025-01-15',
          to: '2025-01-15',
        })
        .expect(200);
      expect(
        filtered.body.items.map((item: { id: string }) => item.id),
      ).toEqual([id]);
      const outside = await owner.agent
        .get(`${prefix}/media`)
        .query({ q: 'Cambios', from: '2025-01-16' })
        .expect(200);
      expect(outside.body.items).toEqual([]);
      const inaccessible = await other.agent
        .get(`${prefix}/media`)
        .query({ q: 'Cambios', location: 'yes' })
        .expect(200);
      expect(inaccessible.body.items).toEqual([]);
      const original = await owner.agent.get(`${route}/original`).expect(200);
      expect(original.body).toEqual(image);
      await owner.agent
        .post(`${route}/purge`)
        .set(csrf)
        .send({ confirm: id })
        .expect(409);
      await owner.agent
        .patch(route)
        .set(csrf)
        .send({ trashed: true })
        .expect(200);
      await owner.agent
        .post(`${route}/purge`)
        .set(csrf)
        .send({ confirm: randomUUID() })
        .expect(400);
      await other.agent
        .post(`${route}/purge`)
        .set(csrf)
        .send({ confirm: id })
        .expect(404);
      await owner.agent
        .post(`${route}/purge`)
        .set(csrf)
        .send({ confirm: id })
        .expect(204);
      await owner.agent.get(route).expect(404);
      const [asset] = await db.query(
        'SELECT sha256 FROM media_objects WHERE owner_id = $1',
        [owner.id],
      );
      expect(
        await readFile(
          join(
            storage.root,
            'originals',
            owner.id,
            asset.sha256.slice(0, 2),
            asset.sha256,
          ),
        ),
      ).toEqual(image);
    });
    it('asocia un original con varios álbumes y conserva el original al retirar uno', async () => {
      const owner = await account();
      const other = await account();
      const media = await register(owner.id, 'albums-test-media');
      const path = `${prefix}/albums`;
      const first = await owner.agent
        .post(path)
        .set(csrf)
        .send({ name: 'Primero' })
        .expect(201);
      const second = await owner.agent
        .post(path)
        .set(csrf)
        .send({ name: 'Segundo' })
        .expect(201);
      const a = first.body.id;
      const b = second.body.id;
      const albumChoices = `${prefix}/media/${media.id}/albums`;
      const eligible = await owner.agent
        .get(`${prefix}/media`)
        .query({ excludeAlbum: a })
        .expect(200);
      expect(eligible.body.items).toMatchObject([{ id: media.id }]);
      await owner.agent
        .post(`${path}/${a}/items`)
        .set(csrf)
        .send({ action: 'add', ids: [media.id] })
        .expect(204);
      await owner.agent
        .post(`${path}/${b}/items`)
        .set(csrf)
        .send({ action: 'add', ids: [media.id] })
        .expect(204);
      await other.agent.get(`${path}/${a}`).expect(404);
      await other.agent.get(albumChoices).expect(404);
      const memberships = await owner.agent.get(albumChoices).expect(200);
      expect(memberships.body).toEqual(expect.arrayContaining([a, b]));
      expect(
        (
          await owner.agent
            .get(`${prefix}/media`)
            .query({ excludeAlbum: a })
            .expect(200)
        ).body.items,
      ).toEqual([]);
      await other.agent
        .post(`${path}/${a}/items`)
        .set(csrf)
        .send({ action: 'remove', ids: [media.id] })
        .expect(404);
      await owner.agent
        .patch(`${path}/${a}`)
        .set(csrf)
        .send({ coverId: media.id })
        .expect(200)
        .expect((reply) => {
          expect(reply.body).toMatchObject({
            customCoverId: media.id,
            coverId: null,
            count: 1,
          });
        });
      await owner.agent
        .post(`${path}/${a}/remove`)
        .set(csrf)
        .send({ confirm: a })
        .expect(204);
      const secondAlbum = await owner.agent
        .get(`${prefix}/media`)
        .query({ album: b })
        .expect(200);
      expect(secondAlbum.body.items[0].id).toBe(media.id);
      await owner.agent.get(`${prefix}/media/${media.id}/original`).expect(200);
    });

    it('conserva álbumes, asociaciones y originales y concede permisos al rol de aplicación', async () => {
      const owner = await account();
      const album = randomUUID();
      const { id: media } = await register(owner.id, 'organization-legacy');
      const sha256 = createHash('sha256').update(image).digest('hex');
      const runner = db.createQueryRunner();
      const schema = `migration_${randomUUID().replaceAll('-', '')}`;
      await runner.startTransaction();
      try {
        await runner.query(
          `CREATE SCHEMA ${schema}; SET LOCAL search_path TO ${schema}`,
        );
        await new Initial1760000000000().up(runner);
        await new MediaCatalog1760000001000().up(runner);
        await new Albums1760000005000().up(runner);
        await runner.query(
          "INSERT INTO users (id, email, name, password_hash) VALUES ($1, 'legacy@example.test', 'Sintético', 'unused')",
          [owner.id],
        );
        await runner.query(
          "INSERT INTO media_objects VALUES ($1, $2, $3, 'image/png')",
          [owner.id, sha256, image.length],
        );
        await runner.query(
          "INSERT INTO media (id, owner_id, sha256, sort_at, metadata) VALUES ($1, $2, $3, now(), '{}')",
          [media, owner.id, sha256],
        );
        await runner.query(
          "INSERT INTO albums (id, owner_id, name, cover_id) VALUES ($1, $2, 'Anterior', $3)",
          [album, owner.id, media],
        );
        await runner.query('INSERT INTO album_media VALUES ($1, $2, $3)', [
          owner.id,
          album,
          media,
        ]);
        await runner.query(`DO $$ BEGIN
          IF to_regrole('photos_app') IS NULL THEN CREATE ROLE photos_app; END IF;
        END $$`);
        await new AlbumFolders1760000013000().up(runner);
        expect(
          await runner.query('SELECT name, cover_id, folder_id FROM albums'),
        ).toEqual([{ name: 'Anterior', cover_id: media, folder_id: null }]);
        expect(await runner.query('SELECT * FROM album_media')).toEqual([
          { owner_id: owner.id, album_id: album, media_id: media },
        ]);
        expect(
          await runner.query('SELECT sha256 FROM media WHERE id = $1', [media]),
        ).toEqual([{ sha256 }]);
        expect(
          await runner.query(`
          SELECT privilege, has_table_privilege('photos_app', 'album_folders', privilege) AS allowed
          FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) privilege
        `),
        ).toEqual([
          { privilege: 'SELECT', allowed: true },
          { privilege: 'INSERT', allowed: true },
          { privilege: 'UPDATE', allowed: true },
          { privilege: 'DELETE', allowed: true },
          { privilege: 'TRUNCATE', allowed: false },
        ]);
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
      const original = await owner.agent
        .get(`${prefix}/media/${media}/original`)
        .expect(200);
      expect(original.body).toEqual(image);
    });

    it('organiza carpetas, bloquea ciclos concurrentes y traslada contenido sin borrar álbumes', async () => {
      const { agent } = await account();
      const outsider = await account();
      const root = `${prefix}/albums`;
      async function folder(name: string, folderId?: string) {
        const reply = await agent
          .post(`${root}/folders`)
          .set(csrf)
          .send({ name, folderId })
          .expect(201);
        return reply.body.id as string;
      }
      const first = await folder('Primera');
      const second = await folder('Segunda');
      const inner = await folder('Subcarpeta', first);
      const album = (
        await agent
          .post(root)
          .set(csrf)
          .send({ name: 'Río', description: 'verano', folderId: inner })
          .expect(201)
      ).body.id;
      await agent
        .patch(`${root}/folders/${inner}`)
        .set(csrf)
        .send({ name: 'Subcarpeta nueva' })
        .expect(204);
      await agent
        .post(`${root}/folders`)
        .set(csrf)
        .send({ name: 'PRIMERA' })
        .expect(409);
      const move = (actor: typeof agent, id: string, folderId: string | null) =>
        actor
          .post(`${root}/organization/move`)
          .set(csrf)
          .send({ folderId, items: [{ id, kind: 'folder' }] });
      await move(agent, first, inner).expect(409);
      await move(agent, first, first).expect(409);
      await move(agent, first, randomUUID()).expect(404);
      await move(outsider.agent, second, null).expect(404);
      await outsider.agent
        .get(`${root}/organization`)
        .query({ folderId: inner })
        .expect(404);
      expect(
        (
          await outsider.agent
            .get(`${root}/organization`)
            .query({ q: 'verano' })
            .expect(200)
        ).body.items,
      ).toEqual([]);
      const search = await agent
        .get(`${root}/organization`)
        .query({ q: 'verano' })
        .expect(200);
      expect(search.body.items).toMatchObject([
        {
          id: album,
          path: [{ id: first }, { id: inner, name: 'Subcarpeta nueva' }],
        },
      ]);
      const parallel = await Promise.all([
        move(agent, first, second),
        move(agent, second, first),
      ]);
      expect(parallel.map(({ status }) => status).sort()).toEqual([204, 409]);
      await move(agent, first, null).expect(204);
      const remove = (data: object) =>
        agent.post(`${root}/folders/${inner}/remove`).set(csrf).send(data);
      await remove({ confirm: inner }).expect(409);
      await remove({ confirm: inner, folderId: inner }).expect(409);
      await remove({ confirm: inner, folderId: null }).expect(204);
      expect(
        (await agent.get(`${root}/${album}`).expect(200)).body.folderId,
      ).toBeNull();
      await agent
        .get(`${root}/organization`)
        .query({ folderId: inner })
        .expect(404);
      let destination = first;
      for (let depth = 2; depth <= 12; depth++)
        destination = await folder(`Nivel ${depth}`, destination);
      await agent
        .post(`${root}/folders`)
        .set(csrf)
        .send({ name: 'Un nivel más', folderId: destination })
        .expect(409);
    });

    it('pagina destinos y aplica lotes idempotentes con portadas válidas y aislamiento', async () => {
      const owner = await account();
      const other = await account();
      const root = `${prefix}/albums`;
      await db.query(
        `INSERT INTO albums (id, owner_id, name) SELECT gen_random_uuid(), $1, 'Colección ' || lpad(i::text, 2, '0')
         FROM generate_series(1, 41) i`,
        [owner.id],
      );
      const first = (
        await owner.agent
          .get(`${root}/organization`)
          .query({ kind: 'album' })
          .expect(200)
      ).body;
      expect(first.items).toHaveLength(40);
      const last = (
        await owner.agent
          .get(`${root}/organization`)
          .query({ offset: first.nextOffset })
          .expect(200)
      ).body;
      expect(last.items.map(({ name }: { name: string }) => name)).toEqual([
        'Colección 41',
      ]);
      const concurrent = request.agent(app);
      await concurrent
        .post(`${prefix}/auth/web/login`)
        .set(csrf)
        .send(owner.credentials)
        .expect(204);
      const added = (
        await concurrent
          .post(root)
          .set(csrf)
          .send({ name: 'A nueva' })
          .expect(201)
      ).body.id;
      const browse = async (offset = 0) =>
        (
          await owner.agent
            .get(`${root}/organization`)
            .query({ kind: 'album', offset })
            .expect(200)
        ).body;
      expect(
        (await browse(first.nextOffset)).items.map(
          ({ id }: { id: string }) => id,
        ),
      ).toEqual([first.items[39].id, last.items[0].id]);
      await concurrent
        .patch(`${root}/${first.items[39].id}`)
        .set(csrf)
        .send({ name: 'Z renombrada' })
        .expect(200);
      expect(
        (await browse(first.nextOffset)).items.map(
          ({ name }: { name: string }) => name,
        ),
      ).toEqual(['Colección 41', 'Z renombrada']);
      await concurrent
        .post(`${root}/${added}/remove`)
        .set(csrf)
        .send({ confirm: added })
        .expect(204);
      const folderId = (
        await concurrent
          .post(`${root}/folders`)
          .set(csrf)
          .send({ name: 'Destino simultáneo' })
          .expect(201)
      ).body.id;
      const moved = first.items[10].id;
      await concurrent
        .post(`${root}/organization/move`)
        .set(csrf)
        .send({ folderId, items: [{ id: moved, kind: 'album' }] })
        .expect(204);
      expect((await browse(first.nextOffset)).items).toEqual([]);
      const refreshed = await browse();
      expect(refreshed.items).toHaveLength(40);
      expect(refreshed.items.at(-1).name).toBe('Z renombrada');
      expect(refreshed.items.map(({ id }: { id: string }) => id)).not.toContain(
        moved,
      );
      const media = await register(owner.id, 'organization-batch');
      const foreign = await register(other.id, 'organization-foreign');
      await db.query(
        "UPDATE processing_jobs SET status = 'ready' WHERE owner_id = $1 AND media_id = $2",
        [owner.id, media.id],
      );
      const albumIds = first.items
        .slice(0, 2)
        .map(({ id }: { id: string }) => id);
      const add = (mediaIds: string[]) =>
        owner.agent
          .post(`${root}/organization/memberships`)
          .set(csrf)
          .send({ albumIds, mediaIds });
      await add([media.id, foreign.id]).expect(404);
      const memberships = `${prefix}/media/${media.id}/albums`;
      expect((await owner.agent.get(memberships).expect(200)).body).toEqual([]);
      await add([media.id, media.id]).expect(204);
      await add([media.id]).expect(204);
      expect(
        (
          await owner.agent.get(memberships).query({ details: '1' }).expect(200)
        ).body.map(({ id }: { id: string }) => id),
      ).toEqual(albumIds);
      expect(
        (await owner.agent.get(`${root}/${albumIds[0]}`).expect(200)).body,
      ).toMatchObject({ coverId: media.id, count: 1, customCoverId: null });
      await owner.agent
        .patch(`${root}/${albumIds[0]}`)
        .set(csrf)
        .send({ coverId: foreign.id })
        .expect(400);
      await owner.agent
        .patch(`${root}/${albumIds[0]}`)
        .set(csrf)
        .send({ coverId: media.id })
        .expect(200);
      await owner.agent
        .patch(`${root}/${albumIds[0]}`)
        .set(csrf)
        .send({ coverId: null })
        .expect(200)
        .expect(({ body }) => {
          expect(body).toMatchObject({
            coverId: media.id,
            customCoverId: null,
          });
        });
    });
  },
);

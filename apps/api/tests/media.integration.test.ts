import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  rmdir,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { Express } from 'express';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { createApp } from '../src/app.js';
import { type Config, readConfig } from '../src/config/env.js';
import { makeDataSource } from '../src/database/data-source.js';
import { hashPassword } from '../src/modules/auth/password.js';
import {
  exportLibrary,
  verifyLibraryExport,
} from '../src/modules/backup/library.js';
import { restoreLibrary } from '../src/modules/backup/restore.js';
import {
  expireStagedArchive,
  processArchiveAnalysis,
} from '../src/modules/imports/archive-analysis.js';
import { importLooseFiles } from '../src/modules/imports/loose-files.js';
import { importTakeout } from '../src/modules/imports/takeout-import.js';
import { registerOriginal } from '../src/modules/media/catalog.js';
import { applyMetadataBatch } from '../src/modules/media/metadata-batch.js';
import { reconcileMetadataSnapshots } from '../src/modules/media/snapshots.js';
import { extractMetadata } from '../src/modules/metadata/extract.js';
import { normalizeMetadata } from '../src/modules/metadata/normalize.js';
import {
  completeProcessing,
  processNext,
} from '../src/modules/processing/worker.js';
import { inspectLibraryStorage } from '../src/modules/storage/reconcile.js';
import {
  initializeVolume,
  type StorageSettings,
} from '../src/modules/storage/volume.js';
import { historicalMigrations } from './fixtures/history.js';
import { Initial1760000000000 } from './fixtures/migrations/1760000000000-initial.js';
import { MediaCatalog1760000001000 } from './fixtures/migrations/1760000001000-media-catalog.js';
import { MediaManagement1760000004000 } from './fixtures/migrations/1760000004000-media-management.js';
import { Albums1760000005000 } from './fixtures/migrations/1760000005000-albums.js';
import { AlbumFolders1760000013000 } from './fixtures/migrations/1760000013000-album-folders.js';
import { MediaOrganization1760000014000 } from './fixtures/migrations/1760000014000-media-organization.js';
import { MetadataReview1760000015000 } from './fixtures/migrations/1760000015000-metadata-review.js';
import { MediaReviewQueue1760000016000 } from './fixtures/migrations/1760000016000-media-review-queue.js';
import { testDatabaseTemplate } from './migrate-test-db.js';
import { zipFixture } from './zip-fixture.js';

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

let accountsInFixture = 0;
async function account(email = `${randomUUID()}@example.test`) {
  const agent = request.agent(app);
  const credentials = { email, password: 'passphrase-test-only' };
  const [family]: { id: string }[] = await db.query(
    'SELECT id FROM libraries WHERE personal_owner IS NULL',
  );
  const main = accountsInFixture++ === 0;
  if (!family) throw new Error('Falta el catálogo familiar.');
  const id = main ? family.id : randomUUID();
  await db.query(
    "INSERT INTO users (id,email,name,password_hash,role,state) VALUES($1,$2,$3,$4,$5,'active')",
    [
      id,
      email,
      'Prueba multimedia',
      await hashPassword(credentials.password),
      main ? 'ADMIN' : 'USER',
    ],
  );
  if (!main) {
    await db.query(
      "INSERT INTO family_members(library_id,user_id,role,accepted) VALUES($1,$2,'reader',true)",
      [family.id, id],
    );
    await db.query('INSERT INTO libraries(id,personal_owner) VALUES($1,$1)', [
      id,
    ]);
  }
  await agent
    .post(`${prefix}/auth/web/login`)
    .set(csrf)
    .send(credentials)
    .expect(204);
  if (main)
    await agent
      .patch(`${prefix}/family/mode`)
      .set(csrf)
      .send({ admin: true })
      .expect(204);
  return { agent, credentials, id };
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
    let template: Awaited<ReturnType<typeof testDatabaseTemplate>>;
    let fixture: Awaited<ReturnType<typeof template.clone>>;
    beforeAll(async () => {
      if (!url) throw new Error('Se requiere photos_test.');
      template = await testDatabaseTemplate(url);
    });
    beforeEach(async () => {
      accountsInFixture = 0;
      fixture = await template.clone();
      db = fixture.db;
      await db.query(
        'UPDATE family_registration SET enabled = true WHERE singleton',
      );
      const root = await mkdtemp(
        join(await realpath(tmpdir()), 'photos-catalog-'),
      );
      storage = { root, volumeId: randomUUID(), maxBytes: 1024 };
      await initializeVolume(storage);
      config = readConfig({
        NODE_ENV: 'test',
        DATABASE_URL: fixture.url,
        WEB_ORIGINS: origin,
        LOG_LEVEL: 'silent',
        JWT_SECRET: randomBytes(32).toString('base64url'),
        MEDIA_ROOT: root,
        MEDIA_VOLUME_ID: storage.volumeId,
        MEDIA_MAX_BYTES: String(storage.maxBytes),
      });
      app = createApp(config, db).app;
    });
    afterEach(async () => {
      await fixture?.dispose();
      if (storage) await rm(storage.root, { recursive: true, force: true });
    });
    afterAll(async () => template?.dispose());

    it('limita la presentación especial a la selección vigente y protege el original', async () => {
      const admin = await account();
      const reader = await account();
      const first = await register(admin.id, 'show-private');
      const second = await register(admin.id, 'show-hidden', alternate);
      expect(await processNext(db, storage)).toBe('ready');
      expect(await processNext(db, storage)).toBe('ready');
      const route = `${prefix}/media`;
      const config = {
        id: randomUUID(),
        normal: false,
        name: 'Fiesta',
        description: '',
        enabled: true,
        schedule: 'now',
        start: '2026-02-01T10:00',
        end: '2026-02-01T18:00',
        zone: 'America/Bogota',
        priority: 2,
        seconds: 5,
        transition: 'fade',
        count: 10,
        order: 'recent',
        criterion: 'all',
        year: 2026,
        from: '2026-01-01',
        to: '2026-12-31',
        collection: null,
        approved: [first.id],
      };
      const save = (enabled: boolean, confirm: boolean) =>
        admin.agent
          .post(`${route}/presentations`)
          .set(csrf)
          .send({ config: { ...config, enabled }, confirm, remove: false });
      await reader.agent.get(`${route}/presentations`).expect(403);
      await reader.agent.get(`${route}/memories`).expect(200, { ids: [] });
      await save(true, false).expect(400);
      const annual = {
        ...config,
        schedule: 'annual',
        start: '2025-12-24T18:00',
        end: '2026-01-02T09:00',
      };
      await admin.agent
        .post(`${route}/presentations`)
        .set(csrf)
        .send({ config: annual, confirm: true, remove: false })
        .expect(204);
      await admin.agent
        .post(`${route}/presentations`)
        .set(csrf)
        .send({ config: annual, confirm: false, remove: true })
        .expect(204);
      for (const criterion of [
        'all',
        'month',
        'anniversary',
        'today',
        'years',
        'year',
        'range',
        'album',
        'folder',
        'favorites',
        'random',
      ]) {
        await admin.agent
          .post(`${route}/presentations/candidates`)
          .set(csrf)
          .send({ ...config, criterion, collection: randomUUID() })
          .expect(200);
      }
      await admin.agent
        .get(`${route}/memories`)
        .expect(200)
        .expect((result) => {
          expect(result.body.ids).toHaveLength(2);
        });
      await save(true, true).expect(204);
      const active = await reader.agent.get(`${route}/memories`).expect(200);
      expect(active.body.ids).toEqual([first.id]);
      const url = `${route}/memories/${config.id}`;
      await reader.agent
        .get(`${url}/${first.id}`)
        .expect(200)
        .expect('Cache-Control', /no-store/);
      const thumbnail = (id: string) =>
        reader.agent.get(`${url}/${id}?size=thumbnail`);
      await thumbnail(first.id)
        .expect(200)
        .expect('Cache-Control', /no-store/);
      await thumbnail(second.id).expect(404);
      await reader.agent.get(`${url}/${second.id}`).expect(404);
      await reader.agent
        .get(`${route}/${first.id}/derivatives/thumbnail`)
        .expect(404);
      await reader.agent.get(`${route}/${first.id}/original`).expect(403);
      await admin.agent
        .post(`${route}/presentations`)
        .set(csrf)
        .send({
          config: { ...config, approved: [second.id] },
          confirm: true,
          remove: false,
        })
        .expect(204);
      await thumbnail(first.id).expect(404);
      await reader.agent.get(`${url}/${first.id}`).expect(404);
      await reader.agent.get(`${url}/${second.id}`).expect(200);
      await admin.agent
        .post(`${route}/presentations`)
        .set(csrf)
        .send({
          config: {
            ...config,
            schedule: 'once',
            start: '2024-01-01T10:00',
            end: '2024-01-01T11:00',
          },
          confirm: true,
          remove: false,
        })
        .expect(204);
      await reader.agent.get(`${url}/${second.id}`).expect(404);
      await save(true, true).expect(204);
      await save(false, false).expect(204);
      await reader.agent.get(`${url}/${first.id}`).expect(404);
      await reader.agent.get(`${route}/memories`).expect(200, { ids: [] });

      await unlink(
        join(storage.root, 'derivatives', admin.id, first.id, 'preview.jpg'),
      );
      await admin.agent
        .get(`${route}/${first.id}/derivatives/thumbnail`)
        .expect('Content-Type', /image\/jpeg/)
        .expect(200);
      await admin.agent
        .get(`${route}/${first.id}/derivatives/preview`)
        .expect(404);
      expect(
        await db.query('SELECT status FROM processing_jobs WHERE media_id=$1', [
          first.id,
        ]),
      ).toEqual([{ status: 'pending' }]);
      expect(await processNext(db, storage)).toBe('ready');
      await admin.agent
        .get(`${route}/${first.id}/derivatives/preview`)
        .expect('Content-Type', /image\/jpeg/)
        .expect(200);
      await unlink(
        join(storage.root, 'derivatives', admin.id, first.id, 'preview.jpg'),
      );
      await admin.agent
        .get(`${route}/${first.id}/derivatives/preview`)
        .expect(404);
      expect(
        await db.query(
          'SELECT status, recovery_attempts FROM processing_jobs WHERE media_id=$1',
          [first.id],
        ),
      ).toEqual([{ status: 'ready', recovery_attempts: 1 }]);
      await db.query(
        "UPDATE processing_jobs SET recovered_at=now()-interval '1 hour' WHERE media_id=$1",
        [first.id],
      );
      await admin.agent
        .get(`${route}/${first.id}/derivatives/preview`)
        .expect(404);
      expect(await processNext(db, storage)).toBe('ready');
      await admin.agent
        .get(`${route}/${first.id}/derivatives/preview`)
        .expect(200);
      await admin.agent
        .post(`${route}/suggestions/review`)
        .set(csrf)
        .send({ category: 'similar', signature: 'a'.repeat(64) })
        .expect(204);
      await admin.agent.get(`${route}/suggestions`).expect(200);
    });

    it('indexa toda la galería y separa las revisiones por categoría al restaurar', async () => {
      const owner = await account();
      const route = `${prefix}/media/suggestions`;
      await db.query(
        "INSERT INTO media_objects SELECT $1,lpad(to_hex(n),64,'0'),n,CASE WHEN n=204 THEN 'video/mp4' ELSE 'image/png' END FROM generate_series(1,204) n",
        [owner.id],
      );
      await db.query(
        `INSERT INTO media(id,owner_id,sha256,sort_at,metadata,snapshot_pending)
      SELECT ('00000000-0000-4000-8000-'||lpad(size_bytes::text,12,'0'))::uuid,owner_id,sha256,now(),
      jsonb_build_object('kind',CASE WHEN mime='video/mp4' THEN 'video' ELSE 'photo' END,'originalName','test.png','width',size_bytes,'height',20,'capturedAt',jsonb_build_object('instant','2025-01-01T10:00:00Z')),false
      FROM media_objects WHERE owner_id=$1`,
        [owner.id],
      );
      await db.query(
        `INSERT INTO media_sources(id,owner_id,media_id,source_key,metadata,private_tags)
        SELECT gen_random_uuid(),owner_id,id,'qa-'||id||'-'||n,'{}','{}' FROM media CROSS JOIN generate_series(1,2)n WHERE owner_id=$1 AND right(id::text,3) IN ('001','204')`,
        [owner.id],
      );
      await db.query(
        `INSERT INTO processing_jobs(media_id,owner_id,status,photo_hash)
        SELECT id,owner_id,'ready',CASE right(id::text,3) WHEN '001' THEN 0::bit(64) WHEN '201' THEN 1::bit(64) ELSE 3::bit(64) END
        FROM media WHERE owner_id=$1 AND right(id::text,3) IN ('001','201','203')`,
        [owner.id],
      );
      expect(await processNext(db, storage)).toBe('ready');
      const get = async (category: string) =>
        (await owner.agent.get(route).query({ category }).expect(200)).body;
      const result = await get('similar');
      expect(result.counts).toMatchObject({
        duplicate: 2,
        similar: 1,
        burst: 1,
        version: 1,
      });
      expect(result.groups[0].members).toHaveLength(3);
      const id = result.groups[0].members[0].id;
      await db.query(
        "UPDATE processing_jobs SET photo_hash=repeat('1',64)::bit(64) WHERE media_id=$1",
        [id],
      );
      expect(await processNext(db, storage)).toBe('ready');
      expect((await get('similar')).groups[0].members).toHaveLength(2);
      await db.query(
        "UPDATE processing_jobs SET photo_hash=B'0'::bit(64) WHERE media_id=$1",
        [id],
      );
      expect(await processNext(db, storage)).toBe('ready');
      expect((await get('similar')).groups[0].members).toHaveLength(3);
      await owner.agent
        .post(`${route}/review`)
        .set(csrf)
        .send({ category: 'similar', signature: result.groups[0].signature })
        .expect(204);
      expect((await get('similar')).counts).toMatchObject({
        similar: 0,
        version: 1,
        burst: 1,
      });
      await db.query('UPDATE media SET trashed_at=now() WHERE id=$1', [id]);
      expect((await get('similar')).groups[0].members).toHaveLength(2);
      await db.query('UPDATE media SET trashed_at=NULL WHERE id=$1', [id]);
      expect((await get('similar')).counts.similar).toBe(0);
      expect((await get('duplicate')).groups).toHaveLength(2);
      expect(
        await db.query('SELECT id FROM media WHERE owner_id=$1', [owner.id]),
      ).toHaveLength(204);
    });

    it('organiza el catálogo activo, retoma entre sesiones y protege los cambios de revisión', async () => {
      const owner = await account();
      const other = await account();
      const first = await register(owner.id, 'review-first');
      const second = await register(owner.id, 'review-second', alternate);
      const outsider = await register(other.id, 'private');
      const path = `${prefix}/media`;
      const update = (
        state: 'pending' | 'reviewed' | 'deferred',
        targets: { id: string; revision: number }[],
      ) =>
        owner.agent
          .post(`${path}/review/status`)
          .set(csrf)
          .send({ state, targets })
          .expect(200);
      await request(app).get(`${path}/review/summary`).expect(401);
      expect(
        (await owner.agent.get(`${path}/review/summary`).expect(200)).body,
      ).toEqual({
        states: { pending: 2, reviewed: 0, deferred: 0 },
        needs: { album: 2, tags: 2, capture: 2, location: 0 },
      });
      await owner.agent
        .patch(`${path}/review/resume`)
        .set(csrf)
        .send({ id: outsider.id })
        .expect(404);
      await owner.agent
        .patch(`${path}/review/resume`)
        .set(csrf)
        .send({ id: first.id })
        .expect(204);
      const secondSession = request.agent(app);
      await secondSession
        .post(`${prefix}/auth/web/login`)
        .set(csrf)
        .send(owner.credentials)
        .expect(204);
      await secondSession
        .patch(`${prefix}/family/mode`)
        .set(csrf)
        .send({ admin: true })
        .expect(204);
      expect(
        (await secondSession.get(`${path}/review/next`).expect(200)).body,
      ).toEqual({ id: first.id });
      const partial = await update('reviewed', [
        { id: first.id, revision: 0 },
        { id: outsider.id, revision: 0 },
      ]);
      expect(partial.body.items).toEqual([
        { id: first.id, status: 'applied' },
        { id: outsider.id, status: 'unavailable' },
      ]);
      expect(
        (await update('reviewed', [{ id: first.id, revision: 0 }])).body
          .items[0].status,
      ).toBe('unchanged');
      expect(
        (await update('pending', [{ id: first.id, revision: 0 }])).body.items[0]
          .status,
      ).toBe('conflict');
      expect(
        (await secondSession.get(`${path}/review/next`).expect(200)).body,
      ).toEqual({ id: second.id });
      const filtered = await owner.agent
        .get(path)
        .query({ review: 'reviewed', need: 'capture', only: first.id })
        .expect(200);
      expect(filtered.body.items).toMatchObject([
        { id: first.id, review: { state: 'reviewed', revision: 1 } },
      ]);
      const albums = `${prefix}/albums`;
      for (const name of ['Recuerdos', 'Vacaciones']) {
        const { body: album } = await owner.agent
          .post(albums)
          .set(csrf)
          .send({ name })
          .expect(201);
        await owner.agent
          .post(`${albums}/${album.id}/items`)
          .set(csrf)
          .send({ action: 'add', ids: [first.id] })
          .expect(204);
      }
      await owner.agent
        .patch(`${path}/${first.id}`)
        .set(csrf)
        .send({
          revision: 0,
          captureDate: { precision: 'year', value: '1998' },
          location: null,
        })
        .expect(200);
      expect(
        (await owner.agent.get(`${path}/review/summary`).expect(200)).body,
      ).toEqual({
        states: { pending: 1, reviewed: 1, deferred: 0 },
        needs: { album: 1, tags: 2, capture: 1, location: 1 },
      });
      expect(
        (await update('deferred', [{ id: second.id, revision: 0 }])).body
          .items[0].status,
      ).toBe('applied');
      expect(
        (await owner.agent.get(`${path}/review/next`).expect(200)).body,
      ).toEqual({ id: null });
      await register(owner.id, 'review-duplicate');
      expect(
        (await owner.agent.get(`${path}/review/summary`).expect(200)).body
          .states,
      ).toEqual({ pending: 0, reviewed: 1, deferred: 1 });
      await owner.agent
        .patch(`${path}/${second.id}`)
        .set(csrf)
        .send({ archived: true })
        .expect(200);
      expect(
        (await owner.agent.get(`${path}/review/summary`).expect(200)).body
          .states.deferred,
      ).toBe(0);
      await owner.agent
        .patch(`${path}/${second.id}`)
        .set(csrf)
        .send({ archived: false })
        .expect(200);
      expect(
        (await update('pending', [{ id: second.id, revision: 1 }])).body
          .items[0].status,
      ).toBe('applied');
      const original = await owner.agent
        .get(`${path}/${first.id}/original`)
        .expect(200);
      expect(createHash('sha256').update(original.body).digest('hex')).toBe(
        createHash('sha256').update(image).digest('hex'),
      );
    });

    it('sostiene 35 decisiones con reanudación y deshace solo una revisión vigente', async () => {
      const owner = await account();
      const item = await register(owner.id, 'revision-undo');
      const path = `${prefix}/media/review`;
      const update = (revision: number, state: string, undo?: true) =>
        owner.agent
          .post(`${path}/status`)
          .set(csrf)
          .send({ state, targets: [{ id: item.id, revision }], undo })
          .expect(200);
      for (let revision = 0; revision < 35; revision++) {
        await owner.agent
          .patch(`${path}/resume`)
          .set(csrf)
          .send({ id: item.id })
          .expect(204);
        const { body } = await update(
          revision,
          revision % 2 ? 'pending' : 'reviewed',
        );
        expect(body.items[0].status).toBe('applied');
      }
      const stale = await update(33, 'pending', true);
      expect(stale.body.items[0].status).toBe('conflict');
      const restored = await update(35, 'pending', true);
      expect(restored.body.items[0].status).toBe('applied');
      const replay = await update(35, 'pending', true);
      expect(replay.body.items[0].status).toBe('conflict');
    });

    it('aplica selecciones de 500 y 1000 archivos en lotes de hasta 100', async () => {
      const owner = await account();
      const ids: { id: string }[] = await db.transaction(async (manager) => {
        await manager.query(
          "INSERT INTO media_objects SELECT $1, lpad(to_hex(n), 64, '0'), 1, 'image/png' FROM generate_series(1, 1000) n",
          [owner.id],
        );
        return manager.query(
          `INSERT INTO media(id, owner_id, sha256, sort_at, metadata, snapshot_pending)
           SELECT gen_random_uuid(), owner_id, sha256, now(), '{"kind":"photo"}', false
           FROM media_objects WHERE owner_id = $1 RETURNING id`,
          [owner.id],
        );
      });
      const path = `${prefix}/media/review`;
      const update = (targets: { id: string; revision: number }[]) =>
        owner.agent
          .post(`${path}/status`)
          .set(csrf)
          .send({ state: 'reviewed', targets });
      const targets = ids.map(({ id }) => ({ id, revision: 0 }));
      await update(targets.slice(0, 101)).expect(400);
      for (let start = 0; start < targets.length; start += 100) {
        const batch = targets.slice(start, start + 100);
        const { body } = await update(batch).expect(200);
        expect(
          body.items.every(
            ({ status }: { status: string }) => status === 'applied',
          ),
        ).toBe(true);
        if (start === 400 || start === 900) {
          const { body: summary } = await owner.agent
            .get(`${path}/summary`)
            .expect(200);
          expect(summary.states.reviewed).toBe(start + 100);
        }
      }
      const replay = await update(targets.slice(0, 100)).expect(200);
      expect(
        replay.body.items.every(
          ({ status }: { status: string }) => status === 'unchanged',
        ),
      ).toBe(true);
    });

    it('rechaza una edición individual obsoleta desde otra sesión', async () => {
      const owner = await account();
      const other = request.agent(app);
      await other
        .post(`${prefix}/auth/web/login`)
        .set(csrf)
        .send(owner.credentials)
        .expect(204);
      await other
        .patch(`${prefix}/family/mode`)
        .set(csrf)
        .send({ admin: true })
        .expect(204);
      const item = await register(owner.id, 'revision-individual');
      const path = `${prefix}/media/${item.id}`;
      const a = await owner.agent.get(path).expect(200);
      const b = await other.get(path).expect(200);
      await other
        .patch(path)
        .set(csrf)
        .send({ title: 'Sin revisión' })
        .expect(428);
      await owner.agent
        .patch(path)
        .set(csrf)
        .send({ title: 'Primera sesión', revision: a.body.revision })
        .expect(200);
      const stale = await other
        .patch(path)
        .set(csrf)
        .send({ title: 'Segunda sesión', revision: b.body.revision });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('METADATA_CONFLICT');
      expect((await other.get(path).expect(200)).body.title).toBe(
        'Primera sesión',
      );
    });

    it('rechaza operaciones vencidas antes y después de depurarlas', async () => {
      const owner = await account();
      const item = await register(owner.id, 'expiración');
      const path = `${prefix}/media/metadata`;
      const [{ id }] = await db.query(
        "SELECT uuidv7(interval '-8 days') AS id",
      );
      await db.query(
        "INSERT INTO media_metadata_batches(owner_id, id, fingerprint, result, expires_at, actor_id) VALUES ($1,$2,'expired','{}',now() - interval '1 day',$1)",
        [owner.id, id],
      );
      const { body: review } = await owner.agent
        .post(`${path}/review`)
        .set(csrf)
        .send({ ids: [item.id] })
        .expect(200);
      const apply = (operationId: string) =>
        owner.agent
          .post(`${path}/batch`)
          .set(csrf)
          .send({
            operationId,
            targets: review.targets,
            changes: { title: 'Guardado' },
          });
      const expired = await apply(id).expect(409);
      expect(expired.body.error.code).toBe('METADATA_BATCH_EXPIRED');
      const applied = await apply(review.operationId).expect(200);
      expect((await apply(review.operationId).expect(200)).body).toEqual(
        applied.body,
      );
      expect(
        await db.query('SELECT id FROM media_metadata_batches WHERE id=$1', [
          id,
        ]),
      ).toEqual([]);
      expect((await apply(id).expect(409)).body.error.code).toBe(
        'METADATA_BATCH_EXPIRED',
      );
    });

    it('detecta el renombrado de una etiqueta elegida y el borrado de una asociación ya revisada', async () => {
      const { agent, id } = await account();
      const item = await register(id, 'revisión-etiquetas');
      const media = `${prefix}/media`;
      const tags = `${media}/tags`;
      const { body: tag } = await agent
        .post(tags)
        .set(csrf)
        .send({ name: 'Inicial' })
        .expect(201);
      const preview = () =>
        agent
          .post(`${media}/metadata/review`)
          .set(csrf)
          .send({ ids: [item.id] })
          .expect(200);
      const apply = (
        review: { operationId: string; targets: unknown[] },
        changes: object,
      ) =>
        agent
          .post(`${media}/metadata/batch`)
          .set(csrf)
          .send({
            operationId: review.operationId,
            targets: review.targets,
            changes,
          })
          .expect(200);
      const reviewed = await preview();
      const { body: updated } = await agent
        .patch(`${tags}/${tag.id}`)
        .set(csrf)
        .send({ name: 'Actualizada' })
        .expect(200);
      expect(updated.revision).toBe(tag.revision + 1);
      const changed = await apply(reviewed.body, {
        tags: {
          action: 'add',
          selection: [{ id: tag.id, revision: tag.revision }],
        },
      });
      expect(changed.body.items).toEqual([
        { id: item.id, status: 'tag_changed' },
      ]);
      await agent
        .patch(`${media}/${item.id}`)
        .set(csrf)
        .send({
          revision: 0,
          tags: {
            action: 'add',
            selection: [{ id: tag.id, revision: updated.revision }],
          },
        })
        .expect(200);
      const reviewedMembership = await preview();
      const removing = await agent.get(`${tags}/${tag.id}/removal`).expect(200);
      await agent
        .post(`${tags}/${tag.id}/remove`)
        .set(csrf)
        .send({ confirmation: removing.body.confirmation })
        .expect(204);
      const conflict = await apply(reviewedMembership.body, {
        tags: { action: 'replace', selection: [] },
      });
      expect(conflict.body.items).toEqual([
        { id: item.id, status: 'conflict' },
      ]);
      const afterRemoval = await preview();
      const missing = await apply(afterRemoval.body, {
        tags: {
          action: 'add',
          selection: [{ id: tag.id, revision: updated.revision }],
        },
      });
      expect(missing.body.items).toEqual([
        { id: item.id, status: 'tag_unavailable' },
      ]);
    });

    it('limita la creación de etiquetas por cuenta y no registra datos privados de las solicitudes', async () => {
      const built = createApp(config, db);
      app = built.app;
      const log = vi.spyOn(built.logger, 'info');
      const owner = await account();
      const outsider = await account();
      const name = 'Etiqueta particular de prueba';
      const path = `${prefix}/media/tags`;
      const { body: tag } = await owner.agent
        .post(path)
        .set(csrf)
        .send({ name })
        .expect(201);
      const privateData = await outsider.agent
        .get(`${path}/${tag.id}/removal`)
        .expect(403);
      expect(JSON.stringify(privateData.body)).not.toContain(name);
      await outsider.agent.get(path).query({ q: name }).expect(200);
      for (let n = 0; n < 29; n += 1)
        await owner.agent
          .post(path)
          .set(csrf)
          .send({ name: `Etiqueta ${n}` })
          .expect(201);
      await owner.agent
        .post(path)
        .set(csrf)
        .send({ name: 'Exceso' })
        .expect(429);
      await outsider.agent
        .post(path)
        .set(csrf)
        .send({ name: 'Mi etiqueta' })
        .expect(403);
      expect(JSON.stringify(log.mock.calls)).not.toContain(name);
      expect(JSON.stringify(log.mock.calls)).not.toContain(tag.id);
      log.mockRestore();
    });

    it('limita por cuenta las consultas de revisión masiva y listado de etiquetas', async () => {
      const owner = await account();
      const other = await account();
      const path = `${prefix}/media`;
      const ids = [randomUUID()];
      const review = (agent: typeof owner.agent) =>
        agent.post(`${path}/metadata/review`).set(csrf).send({ ids });
      const list = (agent: typeof owner.agent) => agent.get(`${path}/tags`);

      for (let index = 0; index < 30; index += 1)
        await review(owner.agent).expect(200);
      const blockedReview = await review(owner.agent);
      expect(blockedReview.status).toBe(429);
      expect(blockedReview.body.error.code).toBe('RATE_LIMITED');
      await review(other.agent).expect(403);

      for (let index = 0; index < 60; index += 1)
        await list(owner.agent).expect(200);
      const blockedList = await list(owner.agent);
      expect(blockedList.status).toBe(429);
      expect(blockedList.body.error.code).toBe('RATE_LIMITED');
      await list(other.agent).expect(200);
    });

    it('exige una confirmación vigente del total al borrar una etiqueta', async () => {
      const owner = await account();
      const first = await register(owner.id, 'confirmación');
      const second = await register(owner.id, 'papelera', alternate);
      const path = `${prefix}/media`;
      const { body: tag } = await owner.agent
        .post(`${path}/tags`)
        .set(csrf)
        .send({ name: 'Revisión' })
        .expect(201);
      const file = (id: string) => owner.agent.patch(`${path}/${id}`).set(csrf);
      await file(first.id)
        .send({
          tags: { action: 'add', selection: [{ id: tag.id, revision: 0 }] },
          archived: true,
          revision: 0,
        })
        .expect(200);
      const preview = await owner.agent.get(`${path}/tags/${tag.id}/removal`);
      expect(preview.status).toBe(200);
      expect(preview.body.count).toBe(1);
      await file(second.id)
        .send({
          tags: { action: 'add', selection: [{ id: tag.id, revision: 0 }] },
          trashed: true,
          revision: 0,
        })
        .expect(200);
      await owner.agent
        .post(`${path}/tags/${tag.id}/remove`)
        .set(csrf)
        .send({ confirmation: preview.body.confirmation })
        .expect(409);
      const current = await owner.agent
        .get(`${path}/tags/${tag.id}/removal`)
        .expect(200);
      expect(current.body.count).toBe(2);
      await owner.agent
        .post(`${path}/tags/${tag.id}/remove`)
        .set(csrf)
        .send({ confirmation: current.body.confirmation })
        .expect(204);
    });

    it('edita las fechas por precisión, pagina los periodos y conserva el original y sus candidatos', async () => {
      const { agent, id: owner } = await account();
      const path = `${prefix}/media`;
      const month = await registerOriginal(db, storage, {
        ownerId: owner,
        sourceKey: 'mes',
        originalName: 'mes.png',
        input: Readable.from([image]),
        takeout: { photoTakenTime: { timestamp: '1124107200' } },
      });
      const year = await register(owner, 'año', alternate);
      const before = await db.query(
        'SELECT metadata, sha256 FROM media WHERE id = $1',
        [month.id],
      );
      await agent
        .patch(`${path}/${month.id}`)
        .set(csrf)
        .send({ captureDate: { precision: 'day', value: '2005-02-29' } })
        .expect(400);
      const { body: edited } = await agent
        .patch(`${path}/${month.id}`)
        .set(csrf)
        .send({
          revision: 0,
          captureDate: { precision: 'month', value: '2005-08' },
        })
        .expect(200);
      expect(edited).toMatchObject({
        partialCapture: { precision: 'month', value: '2005-08' },
        capturedAt: null,
        localTime: null,
        captureSource: 'user',
      });
      await agent
        .patch(`${path}/${year.id}`)
        .set(csrf)
        .send({
          revision: 0,
          captureDate: { precision: 'year', value: '2005' },
        })
        .expect(200);
      await agent.get(`${path}/memories`).expect(200, { ids: [] });
      const suggestions = await agent.get(`${path}/suggestions`).expect(200);
      expect(suggestions.body.counts).toBeDefined();
      await agent.get(`${path}/suggestions?after=invalid`).expect(400);
      const { body: summary } = await agent.get(`${path}/timeline`).expect(200);
      expect(summary).toEqual({
        months: [{ period: '2005-08', count: 1, coverId: null }],
        yearOnly: [{ period: '2005', count: 1, coverId: null }],
        undated: 0,
      });
      const { body: first } = await agent
        .get(path)
        .query({ timeline: 'all', limit: 1 })
        .expect(200);
      const { body: second } = await agent
        .get(path)
        .query({
          timeline: 'all',
          limit: 1,
          sortAt: first.nextCursor.sortAt,
          cursorId: first.nextCursor.id,
          cursorCapture: first.nextCursor.captureTime,
          cursorPeriod: first.nextCursor.period,
        })
        .expect(200);
      expect([first.items[0].id, second.items[0].id]).toEqual([
        month.id,
        year.id,
      ]);
      const { body: august } = await agent
        .get(path)
        .query({ from: '2005-08-01', to: '2005-08-31' })
        .expect(200);
      expect(august.items.map(({ id }: { id: string }) => id)).toEqual([
        month.id,
      ]);
      const { body: narrower } = await agent
        .get(path)
        .query({ from: '2005-08-15', to: '2005-08-20' })
        .expect(200);
      expect(narrower.items).toEqual([]);
      const { body: fullYear } = await agent
        .get(path)
        .query({ from: '2005-01-01', to: '2005-12-31' })
        .expect(200);
      expect(fullYear.items.map(({ id }: { id: string }) => id).sort()).toEqual(
        [month.id, year.id].sort(),
      );
      const { body: afterFirst } = await agent
        .get(path)
        .query({ from: '2005-01-02', to: '2005-12-31' })
        .expect(200);
      expect(afterFirst.items.map(({ id }: { id: string }) => id)).toEqual([
        month.id,
      ]);
      await agent
        .patch(`${path}/${year.id}`)
        .set(csrf)
        .send({
          revision: 1,
          captureDate: { precision: 'day', value: '2004-02-29' },
        })
        .expect(200);
      const { body: leapDay } = await agent
        .get(path)
        .query({ from: '2004-02-29', to: '2004-02-29' })
        .expect(200);
      expect(leapDay.items.map(({ id }: { id: string }) => id)).toEqual([
        year.id,
      ]);
      const { body: restored } = await agent
        .patch(`${path}/${month.id}`)
        .set(csrf)
        .send({
          revision: edited.revision,
          captureDate: { precision: 'original' },
        })
        .expect(200);
      expect(restored.capturedAt).toBe(before[0].metadata.capturedAt.instant);
      expect(restored.partialCapture).toBeUndefined();
      const after = await db.query(
        'SELECT metadata, sha256 FROM media WHERE id = $1',
        [month.id],
      );
      expect(after[0].metadata.candidates).toEqual(
        before[0].metadata.candidates,
      );
      expect(after[0].sha256).toBe(before[0].sha256);
      const original = await agent
        .get(`${path}/${month.id}/original`)
        .expect(200);
      expect(original.body).toEqual(image);
      expect(createHash('sha256').update(original.body).digest('hex')).toBe(
        before[0].sha256,
      );
      const { body: details } = await agent
        .get(`${path}/${month.id}/metadata`)
        .expect(200);
      expect(
        details.history.map(({ fields }: { fields: string[] }) => fields),
      ).toEqual([['captureDate'], ['captureDate']]);
    });

    it('mantiene propiedad, historial y resultados idempotentes al editar etiquetas por lote', async () => {
      const owner = await account();
      const other = await account();
      const first = await register(owner.id, 'first');
      const second = await register(owner.id, 'second', alternate);
      const privateItem = await register(other.id, 'private');
      const path = `${prefix}/media`;
      const create = (name: string) =>
        owner.agent.post(`${path}/tags`).set(csrf).send({ name });
      const { body: tag } = await create('Vacaciones  de verano').expect(201);
      await create(' vacaciones de VERANO ').expect(409);
      const { body: extra } = await create('Otra etiqueta').expect(201);
      const { body: ownTags } = await owner.agent
        .get(`${path}/tags`)
        .expect(200);
      expect(ownTags.items).toHaveLength(2);
      const { body: otherTags } = await other.agent
        .get(`${path}/tags`)
        .expect(200);
      expect(otherTags.items).toEqual([]);
      await other.agent
        .patch(`${path}/tags/${tag.id}`)
        .set(csrf)
        .send({ name: 'Ajena' })
        .expect(403);
      await other.agent.get(`${path}/${first.id}/metadata`).expect(404);
      const { body: review } = await owner.agent
        .post(`${path}/metadata/review`)
        .set(csrf)
        .send({ ids: [first.id, second.id, privateItem.id] })
        .expect(200);
      expect(review.unavailable).toEqual([privateItem.id]);
      const secondSession = request.agent(app);
      await secondSession
        .post(`${prefix}/auth/web/login`)
        .set(csrf)
        .send(owner.credentials)
        .expect(204);
      await secondSession
        .patch(`${prefix}/family/mode`)
        .set(csrf)
        .send({ admin: true })
        .expect(204);
      await secondSession
        .patch(`${path}/${second.id}`)
        .set(csrf)
        .send({ title: 'Otra sesión', revision: 0 })
        .expect(200);
      const body = {
        operationId: review.operationId,
        targets: review.targets,
        changes: {
          tags: {
            action: 'add',
            selection: [tag, extra].map(({ id, revision }) => ({
              id,
              revision,
            })),
          },
        },
      };
      const apply = (data: unknown) =>
        owner.agent
          .post(`${path}/metadata/batch`)
          .set(csrf)
          .send(data as object);
      const { body: result } = await apply(body).expect(200);
      expect(result.items).toEqual(
        expect.arrayContaining([
          { id: first.id, status: 'applied' },
          { id: second.id, status: 'conflict' },
        ]),
      );
      const retry = await apply(body).expect(200);
      expect(retry.body).toEqual(result);
      await apply({ ...body, changes: { title: 'Cambio distinto' } }).expect(
        409,
      );
      const { body: filtered } = await owner.agent
        .get(path)
        .query({ tag: tag.id })
        .expect(200);
      expect(filtered.items).toHaveLength(1);
      expect(filtered.items[0]).toMatchObject({
        id: first.id,
        hasLocation: true,
        title: null,
      });
      const { body: details } = await owner.agent
        .get(`${path}/${first.id}/metadata`)
        .expect(200);
      expect(details.tags).toHaveLength(2);
      expect(details.history).toEqual([
        expect.objectContaining({ fields: ['tags'], mode: 'batch' }),
      ]);
      await owner.agent
        .patch(`${path}/tags/${tag.id}`)
        .set(csrf)
        .send({ name: 'Verano' })
        .expect(200);
      await owner.agent
        .patch(`${path}/${first.id}`)
        .set(csrf)
        .send({
          revision: 1,
          tags: {
            action: 'remove',
            selection: [{ id: extra.id, revision: 0 }],
          },
        })
        .expect(200);
      const { body: renamed } = await owner.agent
        .get(`${path}/${first.id}/metadata`)
        .expect(200);
      expect(renamed.tags).toEqual([{ id: tag.id, name: 'Verano' }]);
      await owner.agent
        .patch(`${path}/${first.id}`)
        .set(csrf)
        .send({
          revision: 2,
          tags: {
            action: 'replace',
            selection: [{ id: extra.id, revision: 0 }],
          },
        })
        .expect(200);
      const confirmation = await owner.agent
        .get(`${path}/tags/${extra.id}/removal`)
        .expect(200);
      await owner.agent
        .post(`${path}/tags/${extra.id}/remove`)
        .set(csrf)
        .send({ confirmation: confirmation.body.confirmation })
        .expect(204);
      const { body: deleted } = await owner.agent
        .get(`${path}/${first.id}/metadata`)
        .expect(200);
      expect(deleted.tags).toEqual([]);
    });

    it('restaura la prioridad de importación y conserva la fecha parcial en álbumes, favoritos y archivo', async () => {
      const owner = await account();
      const path = `${prefix}/media`;
      const item = await register(owner.id, 'prioridad');
      const inputs = [
        {
          exif: {
            'ExifIFD:DateTimeOriginal': '2001:02:03 10:00:00',
            'XMP-exif:DateTimeOriginal': '2002:03:04 11:00:00+00:00',
          },
          source: 'xmp',
        },
        {
          exif: {
            'ExifIFD:DateTimeOriginal': '2001:02:03 10:00:00',
            'XMP-exif:DateTimeOriginal': '2002:03:04 11:00:00',
          },
          source: 'exif',
        },
        {
          takeout: { photoTakenTime: { timestamp: '1124107200' } },
          exif: {
            'ExifIFD:DateTimeOriginal': '2001:02:03 10:00:00',
            'ExifIFD:OffsetTimeOriginal': '+00:00',
          },
          source: 'takeout.photoTakenTime',
        },
      ];
      let revision = 0;
      const patch = (data: object) =>
        owner.agent
          .patch(`${path}/${item.id}`)
          .set(csrf)
          .send({ revision, ...data })
          .expect(200);
      for (const { source, ...input } of inputs) {
        const normalized = normalizeMetadata({
          originalName: 'Sintética.png',
          mime: 'image/png',
          size: image.length,
          ...input,
        });
        expect(normalized.capturedAt?.source).toBe(source);
        await db.query(
          'UPDATE media SET metadata = metadata || $2::jsonb WHERE id = $1',
          [
            item.id,
            {
              capturedAt: normalized.capturedAt,
              candidates: normalized.candidates,
            },
          ],
        );
        revision = (
          await patch({ captureDate: { precision: 'year', value: '1998' } })
        ).body.revision;
        const restored = await patch({
          captureDate: { precision: 'original' },
        });
        revision = restored.body.revision;
        expect(restored.body).toMatchObject({
          captureSource: source,
          capturedAt: normalized.capturedAt?.instant,
          localTime: normalized.capturedAt?.localTime,
        });
      }
      const partialCapture = { precision: 'month', value: '2005-08' };
      await patch({
        captureDate: partialCapture,
        favorite: true,
        archived: true,
      });
      const albums = `${prefix}/albums`;
      const { body: album } = await owner.agent
        .post(albums)
        .set(csrf)
        .send({ name: 'Recuerdos' })
        .expect(201);
      await owner.agent
        .post(`${albums}/${album.id}/items`)
        .set(csrf)
        .send({ action: 'add', ids: [item.id] })
        .expect(204);
      for (const query of [
        { album: album.id },
        { view: 'favorites' },
        { view: 'archive', from: '2005-08-01', to: '2005-08-31' },
      ]) {
        const { body } = await owner.agent.get(path).query(query).expect(200);
        expect(body.items).toMatchObject([{ id: item.id, partialCapture }]);
      }
      expect(
        (await owner.agent.get(path).query({ timeline: 'all' }).expect(200))
          .body.items,
      ).toEqual([]);
      expect(
        (await owner.agent.get(`${path}/${item.id}`).expect(200)).body,
      ).toMatchObject({ partialCapture, capturedAt: null, localTime: null });
    });

    it('confirma la edición masiva aunque la copia derivada deba reconciliarse', async () => {
      const owner = await account();
      const path = `${prefix}/media`;
      const item = await register(owner.id, 'batch-snapshot');
      const snapshot = join(
        storage.root,
        'metadata',
        owner.id,
        `${item.id}.json`,
      );
      const initial = await readFile(snapshot);
      await unlink(snapshot);
      await mkdir(snapshot);
      try {
        const { body: review } = await owner.agent
          .post(`${path}/metadata/review`)
          .set(csrf)
          .send({ ids: [item.id] })
          .expect(200);
        const { body: result } = await owner.agent
          .post(`${path}/metadata/batch`)
          .set(csrf)
          .send({
            operationId: review.operationId,
            targets: review.targets,
            changes: { captureDate: { precision: 'year', value: '1998' } },
          })
          .expect(200);
        expect(result.items).toEqual([{ id: item.id, status: 'applied' }]);
        expect(
          await db.query('SELECT snapshot_pending FROM media WHERE id = $1', [
            item.id,
          ]),
        ).toEqual([{ snapshot_pending: true }]);
      } finally {
        await rmdir(snapshot);
        await writeFile(snapshot, initial);
      }
      expect(await reconcileMetadataSnapshots(db, storage)).toEqual({
        repaired: 1,
        failed: 0,
      });
      expect(JSON.parse(await readFile(snapshot, 'utf8'))).toMatchObject({
        partialCapture: { precision: 'year', value: '1998' },
      });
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
        .send({ revision: 0, capturedAt: '2007-01-02T03:04:05.000Z' })
        .expect(200);
      const correctedTimeline = await owner.agent
        .get(`${path}/timeline`)
        .expect(200);
      expect(correctedTimeline.body.months.at(-1)).toMatchObject({
        period: '2007-01',
        count: 1,
      });
      const { body: zoned } = await owner.agent
        .patch(`${path}/${corrected.id}`)
        .set(csrf)
        .send({ revision: 1, capturedAt: '2007-01-02T22:30:00-05:00' })
        .expect(200);
      expect(zoned).toMatchObject({
        capturedAt: '2007-01-03T03:30:00.000Z',
        localTime: '2007-01-02T22:30:00',
        captureOffsetMinutes: -300,
      });
      await owner.agent
        .patch(`${path}/${corrected.id}`)
        .set(csrf)
        .send({ revision: 2, capturedAt: '2007-01-02T22:30:00+15:00' })
        .expect(400);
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
      await other.agent.get(path).expect(403);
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
      await writeFile(join(photos, 'muestra.png'), alternate);
      const stale = await owner.agent
        .post(`${path}/start`)
        .set(csrf)
        .send({ ...selection, revision: preview.body.revision })
        .expect(409);
      expect(stale.body.error.code).toBe('IMPORT_SOURCE_CHANGED');
      await writeFile(join(photos, 'muestra.png'), image);
      const refreshed = await owner.agent
        .post(`${path}/preview`)
        .set(csrf)
        .send(selection)
        .expect(200);
      await owner.agent
        .post(`${path}/start`)
        .set(csrf)
        .send({
          ...selection,
          revision: refreshed.body.revision,
          newAlbumName: 'Recuerdos revisados',
        })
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
      const albums = await owner.agent.get(`${prefix}/albums`).expect(200);
      expect(albums.body).toEqual([
        expect.objectContaining({ name: 'Recuerdos revisados', count: 1 }),
      ]);
    }, 15000);

    it('acepta los 128 nombres del manifiesto sin ampliar el límite general de JSON', async () => {
      const { agent } = await account();
      const parts = Array.from({ length: 128 }, (_, index) => ({
        name: `parte-${index}-${'a'.repeat(220)}.zip`,
        size: 1024,
      }));
      await agent
        .post(`${prefix}/takeout/archive/prepare`)
        .set(csrf)
        .send({ parts })
        .expect(201);
      const list = await agent.get(`${prefix}/takeout`).expect(200);
      expect(list.body.preparations[0].parts).toHaveLength(128);
      await agent
        .post(`${prefix}/auth/web/register`)
        .set(csrf)
        .send({ parts })
        .expect(413);
    });

    it('lee los originales de una carpeta fragmentada sin modificar las rutas', async () => {
      const owner = await account();
      const path = `${prefix}/takeout/archive`;
      const manifest = Buffer.from(
        JSON.stringify([
          { path: 'Takeout/Google Fotos/Viaje/uno.png', size: image.length },
          {
            path: 'Takeout/Google Fotos/Viaje/dos.png',
            size: alternate.length,
          },
        ]),
      );
      const prefixBytes = Buffer.alloc(4);
      prefixBytes.writeUInt32LE(manifest.length);
      const content = Buffer.concat([prefixBytes, manifest, image, alternate]);
      const {
        body: { id },
      } = await owner.agent
        .post(`${path}/prepare`)
        .set(csrf)
        .send({
          parts: [{ name: 'carpeta.zip', size: content.length, folder: true }],
        })
        .expect(201);
      await owner.agent
        .put(`${path}/${id}/parts/0?offset=0`)
        .set(csrf)
        .set('Content-Type', 'application/octet-stream')
        .set(
          'X-Photos-SHA256',
          createHash('sha256').update(content).digest('hex'),
        )
        .send(content)
        .expect(204);
      const analyzed = await owner.agent
        .post(`${path}/${id}/analyze`)
        .set(csrf)
        .expect(200);
      expect(analyzed.body).toMatchObject({ photos: 2, scanned: 2 });
      await owner.agent.post(`${path}/${id}/discard`).set(csrf).expect(204);
    }, 15000);

    it('reanuda una transferencia fragmentada y comprueba el SHA-256 completo', async () => {
      const owner = await account();
      const path = `${prefix}/takeout`;
      const block = Buffer.alloc(16 * 1024 ** 2);
      const blocks = process.env.PHOTOS_LARGE_TRANSFER_TEST === 'yes' ? 320 : 2;
      const tail = Buffer.from('final de transferencia');
      const size = block.length * blocks + tail.length;
      const {
        body: { id },
      } = await owner.agent
        .post(`${path}/archive/prepare`)
        .set(csrf)
        .send({ parts: [{ name: 'sintetico.zip', size }] })
        .expect(201);
      const target = `${path}/archive/${id}/parts/0`;
      await owner.agent
        .put(`${target}?offset=0`)
        .set({ Origin: origin })
        .send(Buffer.from('test'))
        .expect(403);
      const full = createHash('sha256');
      let client = owner.agent;
      for (let index = 0; index <= blocks; index++) {
        if (index === blocks / 2) {
          client = request.agent(createApp(config, db).app);
          await client
            .post(`${prefix}/auth/web/login`)
            .set(csrf)
            .send(owner.credentials)
            .expect(204);
          await client
            .patch(`${prefix}/family/mode`)
            .set(csrf)
            .send({ admin: true })
            .expect(204);
          const saved = await client.get(target).expect(200);
          expect(saved.body.chunks).toHaveLength(index);
          expect(saved.body.received).toBe(false);
          await client
            .post(`${path}/archive/${id}/analyze`)
            .set(csrf)
            .expect(409);
        }
        block.writeUInt32LE(index, 0);
        const data = index === blocks ? tail : block;
        const digest = createHash('sha256').update(data).digest('hex');
        full.update(data);
        const send = () =>
          client
            .put(`${target}?offset=${index * block.length}`)
            .set(csrf)
            .set('Content-Type', 'application/octet-stream')
            .set('X-Photos-SHA256', digest)
            .send(data);
        await send().expect(204);
        if (!index) await send().expect(204);
      }
      const jobPath = `${path}/archive/${id}/analyze`;
      await client
        .post(jobPath)
        .set(csrf)
        .set('Prefer', 'respond-async')
        .expect(202);
      expect((await client.get(jobPath).expect(200)).body.phase).toBe('queued');
      expect(await processArchiveAnalysis(db, storage)).toBe(true);
      expect((await client.get(jobPath).expect(200)).body.phase).toBe('failed');
      const hash = full.digest('hex');
      const stored = join(
        storage.root,
        'imports',
        id,
        'archives',
        '0',
        `${hash}.zip`,
      );
      const check = createHash('sha256');
      const { createReadStream } = await import('node:fs');
      for await (const data of createReadStream(stored)) check.update(data);
      expect(check.digest('hex')).toBe(hash);
      expect((await client.get(target).expect(200)).body.received).toBe(true);
      expect(await expireStagedArchive(db, storage)).toBe(false);
      await db.query(
        "UPDATE import_jobs SET preparation_expires_at=now()-interval '1 minute' WHERE id=$1",
        [id],
      );
      expect(await expireStagedArchive(db, storage)).toBe(true);
      expect(await expireStagedArchive(db, storage)).toBe(false);
      await expect(
        (await import('node:fs/promises')).stat(stored),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    }, 900000);

    it('retoma únicamente la parte ZIP pendiente en otra sesión y conserva los originales tras confirmar', async () => {
      const owner = await account();
      const other = await account();
      const path = `${prefix}/takeout`;
      const first = zipFixture([
        { path: 'Takeout/Google Fotos/Viaje/uno.png', data: image },
      ]);
      const last = zipFixture([
        { path: 'Takeout/Google Fotos/Viaje/dos.png', data: alternate },
        {
          path: 'Takeout/Google Fotos/Viaje/leer.txt',
          data: 'Conservar el ZIP original',
        },
      ]);
      const {
        body: { id },
      } = await owner.agent
        .post(`${path}/archive/prepare`)
        .set(csrf)
        .send({
          parts: [
            { name: 'uno.zip', size: first.length },
            { name: 'dos.zip', size: last.length },
          ],
        })
        .expect(201);
      const upload = (agent: typeof owner.agent, index: number, data: Buffer) =>
        agent
          .post(`${path}/archive/${id}/parts/${index}`)
          .set(csrf)
          .attach('part:0', data, 'parte.zip');
      await upload(owner.agent, 0, first).expect(204);
      await upload(other.agent, 1, last).expect(403);
      await owner.agent
        .post(`${path}/archive/${id}/confirm`)
        .set(csrf)
        .send({})
        .expect(409);
      const fresh = request.agent(createApp(config, db).app);
      await fresh
        .post(`${prefix}/auth/web/login`)
        .set(csrf)
        .send(owner.credentials)
        .expect(204);
      await fresh
        .patch(`${prefix}/family/mode`)
        .set(csrf)
        .send({ admin: true })
        .expect(204);
      const before = await fresh.get(path).expect(200);
      expect(before.body.preparations[0]).toMatchObject({
        id,
        parts: [{ received: true }, { received: false }],
      });
      await other.agent.get(path).expect(403);
      expect(
        (await fresh.get(`${prefix}/media`).expect(200)).body.items,
      ).toEqual([]);
      const endpoint = `${path}/archive/${id}/parts/1`;
      const digest = createHash('sha256').update(last).digest('hex');
      const chunk = (checksum: string) =>
        fresh
          .put(`${endpoint}?offset=0`)
          .set(csrf)
          .set('Content-Type', 'application/octet-stream')
          .set('X-Photos-SHA256', checksum)
          .send(last);
      await chunk('0'.repeat(64)).expect(409);
      await chunk(digest).expect(204);
      await chunk(digest).expect(204);
      expect((await fresh.get(endpoint).expect(200)).body).toEqual({
        received: true,
        chunks: [digest],
      });
      const endpointAnalysis = `${path}/archive/${id}/analyze`;
      await fresh
        .post(endpointAnalysis)
        .set(csrf)
        .set('Prefer', 'respond-async')
        .expect(202);
      await other.agent.get(endpointAnalysis).expect(403);
      expect((await fresh.get(endpointAnalysis).expect(200)).body.phase).toBe(
        'queued',
      );
      await db.query(
        "UPDATE import_jobs SET web_source=jsonb_set(web_source,'{analysis}', '\"checking\"'),web_worker_pid=NULL WHERE id=$1",
        [id],
      );
      expect(await processArchiveAnalysis(db, storage)).toBe(true);
      const analysis = await fresh.get(endpointAnalysis).expect(200);
      expect(analysis.body).toMatchObject({
        phase: 'ready',
        preview: { photos: 2, scanned: 3 },
      });
      expect(await processArchiveAnalysis(db, storage)).toBe(false);
      await fresh
        .post(`${path}/archive/${id}/confirm`)
        .set(csrf)
        .send({})
        .expect(202);
      await expect
        .poll(
          async () => (await fresh.get(path).expect(200)).body.jobs[0]?.status,
          { timeout: 5000 },
        )
        .toBe('finished');
      const report = await fresh.get(`${path}/${id}/entries`).expect(200);
      expect(report.body.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ result: 'conserved', part: 0 }),
          expect.objectContaining({ result: 'conserved', part: 1 }),
          expect.objectContaining({ result: 'incompatible', part: 1 }),
        ]),
      );
      await other.agent.get(`${path}/${id}/entries`).expect(403);
      expect(
        (await fresh.get(`${path}/history`).expect(200)).body,
      ).toMatchObject({
        items: [
          {
            id,
            total: 3,
            completed: 2,
            results: { conserved: 2, incompatible: 1 },
          },
        ],
        nextOffset: null,
      });
      await other.agent.get(`${path}/history`).expect(403);
      const retained = join(
        storage.root,
        'imports',
        id,
        'archives',
        '1',
        `${createHash('sha256').update(last).digest('hex')}.zip`,
      );
      expect(await readFile(retained)).toEqual(last);
    }, 15000);

    it('limita las cargas desde administración sin cambiar la política de registro', async () => {
      const owner = await account();
      const member = await account();
      const path = `${prefix}/family/upload-limits`;
      const limits = { media: 1, documents: 5, folder: 100 };
      await member.agent.patch(path).set(csrf).send(limits).expect(403);
      await owner.agent
        .patch(path)
        .set(csrf)
        .send({ ...limits, documents: 513 })
        .expect(400);
      await owner.agent.patch(path).set(csrf).send(limits).expect(204);
      const response = await owner.agent
        .get(`${prefix}/family/accounts`)
        .expect(200);
      expect(response.body.uploadLimits).toEqual(limits);
      expect(response.body.registrationEnabled).toBe(true);
      await owner.agent
        .post(`${prefix}/takeout/folder`)
        .set(csrf)
        .attach('file:a.png', image, 'a.png')
        .expect(201);
      await owner.agent
        .post(`${prefix}/media/upload`)
        .set(csrf)
        .set('X-Photos-Upload-Id', randomUUID())
        .set('X-Photos-Filename', 'foto.png')
        .set('Content-Type', 'application/octet-stream')
        .set('Transfer-Encoding', 'chunked')
        .set('X-Photos-Size', String(1024 ** 2 + 1))
        .send()
        .expect(413)
        .expect((res) => expect(res.body.error.code).toBe('UPLOAD_LIMIT'));
    });
    it('une lotes de una sola biblioteca antes de analizar y cierra la carga', async () => {
      const owner = await account();
      const other = await account();
      const path = `${prefix}/takeout/folder`;
      const first = await owner.agent
        .post(path)
        .set(csrf)
        .set('X-Photos-Folder-More', '1')
        .attach('file:a.png', image, 'a.png')
        .expect(201);
      expect(first.body.preview).toBeUndefined();
      const next = (user: typeof owner) =>
        user.agent
          .post(path)
          .set(csrf)
          .set('X-Photos-Folder-Id', first.body.id)
          .attach('file:b.png', image, 'b.png');
      await next(other).expect(403);
      const final = await next(owner).expect(201);
      expect(final.body.id).toBe(first.body.id);
      expect(final.body.preview.scanned).toBe(2);
      await next(owner).expect(404);
    });
    it('permite guardar el inventario de una carpeta formada solo por formatos incompatibles', async () => {
      const { agent } = await account();
      const path = `${prefix}/takeout`;
      const prepared = await agent
        .post(`${path}/folder`)
        .set(csrf)
        .attach('file:prueba.heic', Buffer.alloc(0), 'prueba.heic')
        .expect(201);
      expect(prepared.body.preview).toMatchObject({ scanned: 1, media: 0 });
      const { id } = prepared.body;
      await agent
        .post(`${path}/folder/${id}/confirm`)
        .set(csrf)
        .send({})
        .expect(202);
      await expect
        .poll(
          async () => (await agent.get(path).expect(200)).body.jobs[0]?.status,
          { timeout: 5000 },
        )
        .toBe('finished');
      expect(
        (await agent.get(`${path}/${id}/entries`).expect(200)).body.items,
      ).toMatchObject([{ path: 'prueba.heic', result: 'incompatible' }]);
      expect(
        (await agent.get(`${prefix}/media`).expect(200)).body.items,
      ).toEqual([]);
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
      const prepared = await owner.agent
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
        .expect(201);
      expect(prepared.body.preview).toMatchObject({
        photos: 1,
        matched: 1,
        scanned: 2,
      });
      expect(
        (await owner.agent.get(`${prefix}/media`).expect(200)).body.items,
      ).toEqual([]);
      await owner.agent
        .post(`${path}/folder/${prepared.body.id}/confirm`)
        .set(csrf)
        .send({})
        .expect(202);
      await expect
        .poll(
          async () => (await owner.agent.get(path).expect(200)).body.active,
          { timeout: 5000 },
        )
        .toEqual({ status: 'finished', completed: 1, total: 1 });
      await other.agent.get(path).expect(403);
      const original = await owner.agent.get(`${prefix}/media`).expect(200);
      expect(original.body.items).toMatchObject([
        { originalName: 'foto.png', capturedAt: '2020-09-13T12:26:40.000Z' },
      ]);
      const origins = await owner.agent
        .get(`${prefix}/albums/origins`)
        .expect(200);
      expect(origins.body).toMatchObject([{ folder: 'Viaje', count: 1 }]);
    }, 15000);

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
      await fresh
        .patch(`${prefix}/family/mode`)
        .set(csrf)
        .send({ admin: true })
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
      await other.agent.get(management).expect(403);
      await other.agent.get(`${path}/${id}/entries`).expect(403);
      await other.agent.post(`${path}/${id}/retry`).set(csrf).expect(403);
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

    it('sube y revisa un vídeo MP4 y entrega su original con Range', async () => {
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
      const uploader = { agent: request.agent(app) };
      await uploader.agent
        .post(`${prefix}/auth/web/login`)
        .set(csrf)
        .send(owner.credentials)
        .expect(204);
      await uploader.agent
        .patch(`${prefix}/family/mode`)
        .set(csrf)
        .send({ admin: true })
        .expect(204);
      const created = await uploader.agent
        .post(`${prefix}/media/upload`)
        .set(headers)
        .type('application/octet-stream')
        .send(video)
        .expect(201);
      const path = `${prefix}/media`;
      const { id } = created.body;
      const { body: batch } = await uploader.agent
        .post(`${path}/review/status`)
        .set(csrf)
        .send({ state: 'reviewed', targets: [{ id, revision: 0 }] })
        .expect(200);
      expect(batch.items).toEqual([{ id, status: 'applied' }]);
      const { body: reviewed } = await uploader.agent
        .get(path)
        .query({ review: 'reviewed', kind: 'video' })
        .expect(200);
      expect(reviewed.items).toMatchObject([
        { id, review: { state: 'reviewed', revision: 1 } },
      ]);
      const original = await uploader.agent
        .get(`${path}/${id}/original`)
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
        expect(
          await exportLibrary(db, storage, owner.id, destination, owner.id),
        ).toEqual({ files: 3 });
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

    it('fase 11.1 migra los accesos sin ampliar miembros ni trasladar originales privados', async () => {
      const database = `photos_migration_${randomUUID().replaceAll('-', '')}`;
      await db.query(`CREATE DATABASE "${database}"`);
      const databaseUrl = new URL(config.DATABASE_URL);
      databaseUrl.pathname = `/${database}`;
      const settings = { ...config, DATABASE_URL: databaseUrl.href };
      const old = makeDataSource(settings).setOptions({
        migrations: historicalMigrations
          .map((Migration) => new Migration())
          .filter(
            (migration) =>
              Number(migration.constructor.name.slice(-13)) < 1760000022000,
          )
          .map((migration) => migration.constructor),
      });
      const next = makeDataSource(settings).setOptions({
        migrations: historicalMigrations
          .map((Migration) => new Migration())
          .filter(
            (migration) =>
              Number(migration.constructor.name.slice(-13)) <= 1760000022000,
          )
          .map((migration) => migration.constructor),
      });
      try {
        await old.initialize();
        await old.runMigrations();
        const owner = randomUUID();
        const admin = randomUUID();
        await old.query(
          `INSERT INTO users (id, email, name, password_hash, role)
          VALUES ($1,'older@example.test','Privada','fixture','USER'),
          ($2,'admin@example.test','Administración','fixture','ADMIN')`,
          [owner, admin],
        );
        const id = randomUUID();
        const fullHash = createHash('sha256').update(image).digest('hex');
        await old.query(
          'INSERT INTO media_objects (owner_id, sha256, size_bytes, mime) VALUES ($1, $2, $3, $4)',
          [owner, fullHash, image.length, 'image/png'],
        );
        await old.query(
          'INSERT INTO media (id,owner_id,sha256,sort_at,metadata) VALUES ($1,$2,$3,now(),$4)',
          [id, owner, fullHash, { originalName: 'previa.png' }],
        );
        const [family] = await old.query(
          'SELECT id FROM libraries WHERE personal_owner IS NULL',
        );
        const album = randomUUID();
        const restricted = randomUUID();
        await old.query(
          "INSERT INTO family_members (library_id, user_id, role, accepted) VALUES ($1, $2, 'reader', false)",
          [family.id, owner],
        );
        await old.query(
          "INSERT INTO albums (id, owner_id, name) VALUES ($1,$3,'Compartido'), ($2,$3,'Restringido')",
          [album, restricted, family.id],
        );
        await old.query(
          'INSERT INTO family_album_access (owner_id, album_id, members) VALUES ($1,$2,$3)',
          [family.id, restricted, []],
        );
        await old.destroy();
        await next.initialize();
        await next.runMigrations();
        expect(
          await next.query(
            'SELECT members FROM family_album_access WHERE owner_id = $1 AND album_id = $2',
            [family.id, album],
          ),
        ).toEqual([{ members: [admin] }]);
        expect(
          await next.query(
            'SELECT members FROM family_album_access WHERE owner_id = $1 AND album_id = $2',
            [family.id, restricted],
          ),
        ).toEqual([{ members: [] }]);
        expect(
          await next.query('SELECT id, owner_id, sha256, metadata FROM media'),
        ).toEqual([
          {
            id,
            owner_id: owner,
            sha256: fullHash,
            metadata: { originalName: 'previa.png' },
          },
        ]);
        expect(
          await next.query(
            'SELECT id, personal_owner FROM libraries WHERE personal_owner IS NOT NULL ORDER BY id',
          ),
        ).toEqual(
          [owner, admin].sort().map((id) => ({ id, personal_owner: id })),
        );
        expect(
          await next.query(
            'SELECT user_id, role, accepted FROM family_members WHERE accepted',
          ),
        ).toEqual([{ user_id: admin, role: 'administrator', accepted: true }]);
        expect(
          await next.query(
            'SELECT 1 FROM media JOIN libraries ON libraries.id = media.owner_id WHERE libraries.personal_owner IS NULL',
          ),
        ).toEqual([]);
      } finally {
        if (old.isInitialized) await old.destroy();
        if (next.isInitialized) await next.destroy();
        await db.query(`DROP DATABASE "${database}"`);
      }
    }, 30_000);

    it('fase 09 verifica integridad, papelera e inventario de la cuenta', async () => {
      const owner = await account();
      const other = await account();
      const first = await register(owner.id, 'disk-photo');
      const second = await register(owner.id, 'disk-trash', alternate);
      await register(other.id, 'disk-private');
      const base = `${prefix}/media`;
      const sha = createHash('sha256').update(image).digest('hex');
      const original = join(
        storage.root,
        'originals',
        owner.id,
        sha.slice(0, 2),
        sha,
      );
      const derived = join(storage.root, 'derivatives', owner.id, second.id);
      await mkdir(derived, { recursive: true });
      await writeFile(join(derived, 'thumbnail.jpg'), alternate);
      const integrity = `${base}/${first.id}/integrity`;
      await owner.agent.post(integrity).expect(403);
      await other.agent.post(integrity).set(csrf).expect(403);
      expect(
        (await owner.agent.post(integrity).set(csrf).expect(200)).body.status,
      ).toBe('ok');
      const corrupted = Buffer.from(image);
      corrupted[corrupted.length - 1] = (corrupted.at(-1) ?? 0) ^ 1;
      await writeFile(original, corrupted);
      expect(
        (await owner.agent.post(integrity).set(csrf).expect(200)).body.status,
      ).toBe('hash-mismatch');
      await writeFile(original, image);

      const trash = `${base}/${second.id}`;
      await owner.agent
        .patch(trash)
        .set(csrf)
        .send({ trashed: true })
        .expect(200);
      const { body: stats } = await owner.agent
        .get(`${base}/storage`)
        .expect(200);
      expect(stats).toMatchObject({
        photographs: { count: 2, bytes: image.length + alternate.length },
        videos: { count: 0, bytes: 0 },
        derivatives: { count: 1, bytes: alternate.length },
        trash: { count: 1, bytes: alternate.length },
        largest: [
          expect.objectContaining({ id: first.id, trashed: false }),
          expect.objectContaining({ id: second.id, trashed: true }),
        ],
      });
      await other.agent.get(`${base}/storage`).expect(403);
      await owner.agent
        .patch(trash)
        .set(csrf)
        .send({ trashed: false })
        .expect(200);
      expect(
        (await owner.agent.get(`${base}?view=trash`).expect(200)).body.items,
      ).toEqual([]);
      await owner.agent
        .patch(trash)
        .set(csrf)
        .send({ trashed: true })
        .expect(200);
      await owner.agent
        .post(`${trash}/purge`)
        .set(csrf)
        .send({ confirm: second.id })
        .expect(204);
      expect(
        (await owner.agent.get(`${base}/storage`).expect(200)).body.unlinked,
      ).toEqual({ count: 1, bytes: alternate.length });
      const inventory = await inspectLibraryStorage(db, storage);
      const unlinked = createHash('sha256').update(alternate).digest('hex');
      expect(inventory.unreferencedOriginal?.examples).toContain(
        `${owner.id}/${unlinked.slice(0, 2)}/${unlinked}`,
      );
      expect(inventory.orphanDerivative?.examples).toContain(
        `${owner.id}/${second.id}/thumbnail.jpg`,
      );
      expect(
        await readFile(
          join(
            storage.root,
            'originals',
            owner.id,
            unlinked.slice(0, 2),
            unlinked,
          ),
        ),
      ).toEqual(alternate);
      expect(await readFile(join(derived, 'thumbnail.jpg'))).toEqual(alternate);
    });

    it('fase 09 restaura un portable v1 completo en otro volumen y otra base', async () => {
      const owner = await account();
      const stranger = await account();
      const first = await register(owner.id, 'portable-photo');
      const second = await register(owner.id, 'portable-second', alternate);
      const privatePhoto = await register(stranger.id, 'private-photo');
      const albums = `${prefix}/albums`;
      const media = `${prefix}/media`;
      const { body: root } = await owner.agent
        .post(`${albums}/folders`)
        .set(csrf)
        .send({ name: 'Viajes' })
        .expect(201);
      const { body: child } = await owner.agent
        .post(`${albums}/folders`)
        .set(csrf)
        .send({ name: '2021', folderId: root.id })
        .expect(201);
      const { body: left } = await owner.agent
        .post(albums)
        .set(csrf)
        .send({ name: 'Montaña', folderId: child.id })
        .expect(201);
      const { body: right } = await owner.agent
        .post(albums)
        .set(csrf)
        .send({ name: 'Selección' })
        .expect(201);
      for (const id of [left.id, right.id])
        await owner.agent
          .post(`${albums}/${id}/items`)
          .set(csrf)
          .send({ action: 'add', ids: [first.id] })
          .expect(204);
      const { body: tag } = await owner.agent
        .post(`${media}/tags`)
        .set(csrf)
        .send({ name: 'Sendero' })
        .expect(201);
      const original = `${media}/${first.id}`;
      await owner.agent
        .patch(original)
        .set(csrf)
        .send({
          revision: 0,
          title: 'Salida',
          location: {
            latitude: 40.416775123,
            longitude: -3.703790123,
            altitude: null,
          },
          captureDate: { precision: 'month', value: '2021-08' },
          tags: {
            action: 'add',
            selection: [{ id: tag.id, revision: tag.revision }],
          },
        })
        .expect(200);
      const rules = { tag: tag.id, inAlbum: left.id, q: 'salida' };
      const { body: smart } = await owner.agent
        .post(albums)
        .set(csrf)
        .send({ name: 'Coincidencias', rules })
        .expect(201);
      await owner.agent
        .post(`${media}/photo-groups`)
        .set(csrf)
        .send({
          kind: 'versions',
          memberIds: [first.id, second.id],
          representativeId: first.id,
        })
        .expect(204);
      await owner.agent
        .patch(`${media}/${second.id}`)
        .set(csrf)
        .send({ trashed: true })
        .expect(200);

      const fixture = await mkdtemp(
        join(await realpath(tmpdir()), 'photos-portable-restore-'),
      );
      const database = `photos_restore_${randomUUID().replaceAll('-', '')}`;
      const backup = join(fixture, 'backup');
      const legacy = join(fixture, 'legacy');
      const destination = {
        ...storage,
        root: join(fixture, 'restored'),
        volumeId: randomUUID(),
      };
      let restored: DataSource | undefined;
      await db.query(`CREATE DATABASE "${database}"`);
      try {
        const parts = join(fixture, 'input');
        const takeout = join(parts, 'Takeout', 'Google Fotos', 'Viaje');
        await mkdir(takeout, { recursive: true });
        const sidecar = Buffer.from(
          JSON.stringify({
            title: 'foto.png',
            description: 'Procedencia sintética',
          }),
        );
        await writeFile(join(takeout, 'foto.png'), image);
        await writeFile(join(takeout, 'foto.png.json'), sidecar);
        await importTakeout(db, storage, {
          ownerId: owner.id,
          jobId: randomUUID(),
          parts: [parts],
        });
        const restoreUrl = new URL(config.DATABASE_URL);
        restoreUrl.pathname = `/${database}`;
        const restoredConfig = {
          ...config,
          DATABASE_URL: restoreUrl.toString(),
          MEDIA_ROOT: destination.root,
          MEDIA_VOLUME_ID: destination.volumeId,
        };
        restored = await makeDataSource(restoredConfig).initialize();
        await restored.runMigrations();
        await restored.query(
          'UPDATE family_registration SET enabled=true WHERE singleton',
        );
        await mkdir(destination.root);
        await initializeVolume(destination);
        const browser = request.agent(createApp(restoredConfig, restored).app);
        const login = {
          email: 'portfolio@example.test',
          password: 'passphrase-test-only',
        };
        await browser
          .post(`${prefix}/auth/web/register`)
          .set(csrf)
          .send({ ...login, name: 'Destino sintético' })
          .expect(204);
        await restored.query(
          "UPDATE users SET state = 'active', role = 'ADMIN' WHERE email = $1",
          [login.email],
        );
        await browser
          .post(`${prefix}/auth/web/login`)
          .set(csrf)
          .send(login)
          .expect(204);
        await browser
          .patch(`${prefix}/family/mode`)
          .set(csrf)
          .send({ admin: true })
          .expect(204);
        const [target] = await restored.query(
          'SELECT id FROM libraries WHERE personal_owner IS NULL',
        );
        await exportLibrary(db, storage, owner.id, backup, owner.id);
        expect((await verifyLibraryExport(backup)).files).toBe(6);
        expect(
          await restoreLibrary(restored, destination, target.id, backup),
        ).toEqual({
          originals: 2,
          snapshots: { repaired: 2, failed: 0 },
        });
        await expect(
          restoreLibrary(restored, destination, target.id, backup),
        ).rejects.toThrow('vacío');
        expect(
          (
            await browser
              .get(`${albums}/organization`)
              .query({ folderId: child.id })
              .expect(200)
          ).body,
        ).toMatchObject({
          breadcrumbs: [{ id: root.id }, { id: child.id }],
          items: [expect.objectContaining({ id: left.id })],
        });
        for (const id of [left.id, right.id, smart.id]) {
          const contents = await browser
            .get(media)
            .query({ album: id })
            .expect(200);
          expect(contents.body.items).toEqual([
            expect.objectContaining({
              id: first.id,
              partialCapture: { precision: 'month', value: '2021-08' },
            }),
          ]);
        }
        expect(
          (await browser.get(`${albums}/${smart.id}`).expect(200)).body.rules,
        ).toEqual(rules);
        expect(
          (await browser.get(`${media}/photo-groups`).expect(200)).body.items,
        ).toEqual([
          expect.objectContaining({
            kind: 'versions',
            representativeId: first.id,
            members: [expect.objectContaining({ id: first.id })],
          }),
        ]);
        expect(
          await restored.query(
            'SELECT actor_id, changes FROM media_metadata_history WHERE owner_id = $1 AND media_id = $2',
            [target.id, first.id],
          ),
        ).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              actor_id: owner.id,
              changes: expect.objectContaining({
                title: expect.objectContaining({ after: 'Salida' }),
              }),
            }),
            expect.objectContaining({
              actor_id: owner.id,
              changes: {
                groupCreated: { before: null, after: expect.any(String) },
              },
            }),
          ]),
        );
        expect(
          (await browser.get(`${original}/original`).expect(200)).body,
        ).toEqual(image);
        expect(
          (await browser.get(`${original}/map-location`).expect(200)).body
            .location,
        ).toEqual({
          latitude: 40.416775123,
          longitude: -3.703790123,
          altitude: null,
          source: 'user',
        });
        const [entry]: { sidecar_key: string }[] = await restored.query(
          'SELECT sidecar_key FROM import_entries WHERE owner_id = $1 AND sidecar_key IS NOT NULL',
          [target.id],
        );
        expect(entry?.sidecar_key.startsWith(`sources/${target.id}/`)).toBe(
          true,
        );
        expect(
          await readFile(join(destination.root, entry?.sidecar_key ?? '')),
        ).toEqual(sidecar);
        expect(
          (await browser.get(`${media}?view=trash`).expect(200)).body.items,
        ).toEqual([expect.objectContaining({ id: second.id })]);
        await browser.get(`${media}/${privatePhoto.id}`).expect(404);

        await cp(backup, legacy, { recursive: true });
        const previousKinds = new Set([
          'media',
          'album',
          'membership',
          'source',
          'import',
          'entry',
        ]);
        const catalog = `${(
          await readFile(join(legacy, 'catalog.ndjson'), 'utf8')
        )
          .trimEnd()
          .split('\n')
          .map((line) => JSON.parse(line))
          .filter((row) => previousKinds.has(row.kind) && row.id !== smart.id)
          .map((row) => {
            const { folder_id: _folder, rules: _rules, ...previous } = row;
            return JSON.stringify(previous);
          })
          .join('\n')}\n`;
        const manifestPath = join(legacy, 'manifest.ndjson');
        const manifest = (await readFile(manifestPath, 'utf8'))
          .trimEnd()
          .split('\n')
          .map((line) => JSON.parse(line))
          .map((entry) =>
            entry.path === 'catalog.ndjson'
              ? {
                  ...entry,
                  bytes: Buffer.byteLength(catalog),
                  sha256: createHash('sha256').update(catalog).digest('hex'),
                }
              : entry,
          );
        await writeFile(join(legacy, 'catalog.ndjson'), catalog);
        await writeFile(
          manifestPath,
          `${manifest.map((entry) => JSON.stringify(entry)).join('\n')}\n`,
        );
        expect((await verifyLibraryExport(legacy)).files).toBe(6);
      } finally {
        await restored?.destroy();
        await db.query(`DROP DATABASE "${database}"`);
        await rm(fixture, { recursive: true, force: true });
      }
    }, 30_000);

    it('fase 08 agrupa coordenadas propias y actualiza el mapa al corregirlas', async () => {
      const owner = await account();
      const outsider = await account();
      const first = await register(owner.id, 'places-first');
      const second = await register(owner.id, 'places-second', alternate);
      await register(outsider.id, 'places-private');
      for (let count = 0; count < 3; count++)
        expect(await processNext(db, storage)).toBe('ready');
      const media = `${prefix}/media`;
      const world = '-180,-90,180,90';
      const groups = (area = world) =>
        owner.agent.get(`${media}/places`).query({ area }).expect(200);
      const firstGroups = await groups('-3,-2,3,2');
      expect(firstGroups.headers['cache-control']).toBe('private, no-store');
      expect(firstGroups.body).toEqual([
        expect.objectContaining({
          latitude: 0,
          longitude: 2,
          count: 2,
          coincident: true,
        }),
      ]);
      const cover = firstGroups.body[0].coverId as string;
      expect([first.id, second.id]).toContain(cover);
      await owner.agent
        .get(`${media}/${cover}/derivatives/thumbnail`)
        .expect(200);
      await outsider.agent
        .get(`${media}/${cover}/derivatives/thumbnail`)
        .expect(404);
      const { body: neighboring } = await owner.agent
        .get(media)
        .query({ area: firstGroups.body[0].area, kind: 'photo' })
        .expect(200);
      expect(
        new Set(neighboring.items.map(({ id }: { id: string }) => id)),
      ).toEqual(new Set([first.id, second.id]));
      const { body: privateGroups } = await outsider.agent
        .get(`${media}/places`)
        .query({ area: world })
        .expect(200);
      expect(privateGroups).toEqual([]);
      await request(app)
        .get(`${media}/places`)
        .query({ area: world })
        .expect(401);
      await owner.agent
        .get(`${media}/places`)
        .query({ area: '0,0,181,90' })
        .expect(400);
      await owner.agent.get(media).query({ area: '2,0,1,5' }).expect(200);

      const photo = `${media}/${second.id}`;
      const location = { latitude: 90, longitude: 180, altitude: null };
      await outsider.agent.get(`${photo}/location`).expect(404);
      await outsider.agent
        .patch(photo)
        .set(csrf)
        .send({ revision: 0, location })
        .expect(403);
      await owner.agent
        .patch(photo)
        .set(csrf)
        .send({
          revision: 0,
          location: { ...location, latitude: 91 },
        })
        .expect(400);
      const { body: changed } = await owner.agent
        .patch(photo)
        .set(csrf)
        .send({ revision: 0, location })
        .expect(200);
      expect(
        (await owner.agent.get(`${photo}/location`).expect(200)).body,
      ).toEqual(location);
      expect((await groups()).body).toHaveLength(2);
      const { body: edge } = await groups('179,89,180,90');
      expect(edge).toEqual([
        expect.objectContaining({ count: 1, sampleId: second.id }),
      ]);
      expect(
        (await owner.agent.get(media).query({ area: edge[0].area }).expect(200))
          .body.items,
      ).toEqual([expect.objectContaining({ id: second.id })]);
      const westPoint = {
        latitude: 89.987654321,
        longitude: -179.9999754321,
        altitude: null,
      };
      await owner.agent
        .patch(`${media}/${first.id}`)
        .set(csrf)
        .send({ revision: 0, location: westPoint })
        .expect(200);
      const wrapped = '179,89,-179,90';
      expect((await groups(wrapped)).body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            latitude: westPoint.latitude,
            longitude: westPoint.longitude,
            count: 1,
            sampleId: first.id,
          }),
          expect.objectContaining({
            latitude: 90,
            longitude: 180,
            count: 1,
            sampleId: second.id,
          }),
        ]),
      );
      expect(
        (await owner.agent.get(media).query({ area: wrapped }).expect(200)).body
          .items,
      ).toHaveLength(2);
      await owner.agent
        .patch(photo)
        .set(csrf)
        .send({ revision: changed.revision, location: null })
        .expect(200);
      expect((await groups()).body).toEqual([
        expect.objectContaining({ count: 1, sampleId: first.id }),
      ]);
      const original = await owner.agent.get(`${photo}/original`).expect(200);
      expect(original.body).toEqual(alternate);
      await owner.agent
        .patch(`${media}/${first.id}`)
        .set(csrf)
        .send({ archived: true })
        .expect(200);
      expect((await groups()).body).toEqual([]);
    });

    it('fase 07 combina búsqueda por texto y filtros, pagina y aísla los resultados', async () => {
      const owner = await account();
      const stranger = await account();
      const first = await register(owner.id, 'upload:mountain');
      const second = await register(owner.id, 'upload:alternate', alternate);
      const privatePhoto = await register(stranger.id, 'upload:private');
      const media = `${prefix}/media`;
      const albums = `${prefix}/albums`;
      const { body: collection } = await owner.agent
        .post(albums)
        .set(csrf)
        .send({ name: 'Caminatas' })
        .expect(201);
      const { body: tag } = await owner.agent
        .post(`${media}/tags`)
        .set(csrf)
        .send({ name: 'Montaña' })
        .expect(201);
      await owner.agent
        .post(`${albums}/${collection.id}/items`)
        .set(csrf)
        .send({ action: 'add', ids: [first.id, second.id] })
        .expect(204);
      for (const id of [first.id, second.id]) {
        await db.query(
          'INSERT INTO media_tag_memberships (owner_id, media_id, tag_id) VALUES ($1, $2, $3)',
          [owner.id, id, tag.id],
        );
      }
      await db.query(
        'UPDATE media SET metadata = metadata || $2::jsonb WHERE id = ANY($1::uuid[])',
        [
          [first.id, second.id, privatePhoto.id],
          {
            description: { text: 'Cordillera al amanecer', source: 'user' },
            capturedAt: {
              instant: null,
              localTime: '2021-08-03T08:30:00',
              offsetMinutes: null,
              source: 'exif',
            },
            camera: {
              make: 'Sintética',
              model: 'Cordillera',
              lens: null,
              iso: null,
              aperture: null,
              exposureSeconds: null,
              focalLengthMm: null,
            },
            deviceType: 'ANDROID_PHONE',
            width: 800,
            height: 600,
          },
        ],
      );
      const filters = {
        q: 'amanecer',
        tag: tag.id,
        inAlbum: collection.id,
        kind: 'photo',
        origin: 'upload',
        format: 'image/png',
        camera: 'cordillera',
        device: 'ANDROID_PHONE',
        from: '2021-08-01',
        to: '2021-08-31',
        minWidth: 800,
        minHeight: 600,
        review: 'pending',
      };
      const { body: page } = await owner.agent
        .get(media)
        .query({ ...filters, limit: 1 })
        .expect(200);
      const { body: next } = await owner.agent
        .get(media)
        .query({
          ...filters,
          limit: 1,
          cursorId: page.nextCursor.id,
          sortAt: page.nextCursor.sortAt,
        })
        .expect(200);
      expect(
        new Set(
          [...page.items, ...next.items].map(({ id }: { id: string }) => id),
        ),
      ).toEqual(new Set([first.id, second.id]));
      expect(next.nextCursor).toBeNull();
      expect(
        (await owner.agent.get(media).query({ q: 'nombre.pn' }).expect(200))
          .body.items,
      ).toHaveLength(2);
      expect(
        (
          await owner.agent
            .get(media)
            .query({ ...filters, minWidth: 801 })
            .expect(200)
        ).body.items,
      ).toEqual([]);
      await stranger.agent.get(media).query(filters).expect(403);
      await owner.agent
        .get(media)
        .query({ minDuration: 2, maxDuration: 1 })
        .expect(400);

      const clip = join(storage.root, 'search-duration.mp4');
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
          clip,
        ],
        { timeout: 10_000 },
      );
      const bytes = await readFile(clip);
      const video = await registerOriginal(
        db,
        { ...storage, maxBytes: 16_384 },
        {
          ownerId: owner.id,
          sourceKey: 'loose:test-clip',
          originalName: 'clip.mp4',
          input: Readable.from([bytes]),
        },
      );
      const { body: videos } = await owner.agent
        .get(media)
        .query({
          kind: 'video',
          format: 'video/mp4',
          origin: 'loose',
          minDuration: 0,
          maxDuration: 1,
        })
        .expect(200);
      expect(videos.items.map(({ id }: { id: string }) => id)).toEqual([
        video.id,
      ]);
      expect(
        (await owner.agent.get(media).query({ minDuration: 2 }).expect(200))
          .body.items,
      ).toEqual([]);
    });

    it('fase 07 guarda, actualiza y protege las reglas de los álbumes inteligentes', async () => {
      const owner = await account();
      const stranger = await account();
      const first = await register(owner.id, 'rules-first');
      const second = await register(owner.id, 'rules-second', alternate);
      const outsiderAlbumId = randomUUID();
      await db.query(
        "INSERT INTO albums(id,owner_id,name) VALUES($1,$2,'Histórico')",
        [outsiderAlbumId, stranger.id],
      );
      const albums = `${prefix}/albums`;
      const media = `${prefix}/media`;
      await owner.agent
        .patch(`${media}/${first.id}`)
        .set(csrf)
        .send({ revision: 0, title: 'Panorama' })
        .expect(200);
      const data = { name: 'Vistas', rules: { q: 'panorama', kind: 'photo' } };
      await owner.agent.post(albums).send(data).expect(403);
      await owner.agent
        .post(albums)
        .set(csrf)
        .send({ ...data, rules: {} })
        .expect(400);
      await owner.agent
        .post(albums)
        .set(csrf)
        .send({
          ...data,
          rules: { inAlbum: outsiderAlbumId },
        })
        .expect(404);
      const { body: album } = await owner.agent
        .post(albums)
        .set(csrf)
        .send(data)
        .expect(201);
      expect(album).toMatchObject({ rules: data.rules, count: 1 });
      const url = `${albums}/${album.id}`;
      const contents = () =>
        owner.agent.get(media).query({ album: album.id }).expect(200);
      expect(
        (await contents()).body.items.map(({ id }: { id: string }) => id),
      ).toEqual([first.id]);
      await stranger.agent.get(url).expect(404);
      await stranger.agent
        .patch(url)
        .set(csrf)
        .send({ rules: { q: 'panorama' } })
        .expect(404);
      expect(
        (await stranger.agent.get(media).query({ album: album.id }).expect(200))
          .body.items,
      ).toEqual([]);
      await owner.agent
        .post(`${url}/items`)
        .set(csrf)
        .send({ action: 'add', ids: [second.id] })
        .expect(409);
      await owner.agent
        .patch(`${media}/${second.id}`)
        .set(csrf)
        .send({ revision: 0, description: 'Otro panorama' })
        .expect(200);
      expect((await owner.agent.get(url).expect(200)).body.count).toBe(2);
      expect((await contents()).body.items).toHaveLength(2);
      await owner.agent
        .patch(url)
        .set(csrf)
        .send({ rules: { q: 'otro' } })
        .expect(200);
      expect(
        (await contents()).body.items.map(({ id }: { id: string }) => id),
      ).toEqual([second.id]);
      await owner.agent
        .patch(`${media}/${second.id}`)
        .set(csrf)
        .send({ revision: 1, archived: true })
        .expect(200);
      expect((await contents()).body.items).toEqual([]);
      const { body: page } = await owner.agent
        .get(`${albums}/organization`)
        .expect(200);
      expect(page.items).toContainEqual(
        expect.objectContaining({ id: album.id, smart: true }),
      );
      expect(
        (await owner.agent.get(albums).query({ manual: '1' }).expect(200)).body,
      ).toEqual([]);
    });

    it('compara similitudes, guarda grupos manuales y conserva originales aislados', async () => {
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
        `UPDATE media SET metadata = metadata || jsonb_build_object(
          'capturedAt', jsonb_build_object('instant', '2020-01-01T10:00:00Z'::text),
          'width', CASE WHEN id = $1 THEN 1 ELSE 2 END
        ) WHERE id IN ($1, $2)`,
        [first.id, second.id],
      );
      const path = `${prefix}/media/${first.id}/similar`;
      const groups = `${prefix}/media/photo-groups`;
      const response = await owner.agent.get(path).expect(200);
      expect(response.body).toEqual({
        available: true,
        group: null,
        items: [
          expect.objectContaining({
            id: second.id,
            possibleBurst: true,
            possibleVersion: true,
            grouped: false,
          }),
        ],
      });
      await outsider.agent.get(path).expect(404);
      const input = {
        kind: 'burst',
        representativeId: first.id,
        memberIds: [first.id, second.id],
      };
      await owner.agent.post(groups).send(input).expect(403);
      await owner.agent
        .post(groups)
        .set(csrf)
        .send({
          ...input,
          memberIds: [first.id, remote.id],
        })
        .expect(404);
      const requests = await Promise.all([
        owner.agent.post(groups).set(csrf).send(input),
        owner.agent.post(groups).set(csrf).send(input),
      ]);
      expect(requests.map(({ status }) => status).sort()).toEqual([204, 409]);
      const saved = await owner.agent.get(path).expect(200);
      const group = saved.body.group;
      expect(group).toMatchObject({
        kind: 'burst',
        representativeId: first.id,
        members: expect.arrayContaining([
          expect.objectContaining({ id: first.id }),
          expect.objectContaining({ id: second.id }),
        ]),
      });
      expect((await owner.agent.get(groups)).body.items).toEqual([group]);
      expect((await outsider.agent.get(groups)).body.items).toEqual([]);
      const update = `${groups}/${group.id}`;
      await outsider.agent
        .patch(update)
        .set(csrf)
        .send({ representativeId: remote.id })
        .expect(403);
      await owner.agent
        .patch(update)
        .set(csrf)
        .send({ representativeId: remote.id })
        .expect(404);
      await owner.agent
        .patch(update)
        .set(csrf)
        .send({ representativeId: second.id })
        .expect(204);
      expect((await owner.agent.get(path)).body.group.representativeId).toBe(
        second.id,
      );
      await outsider.agent
        .post(`${update}/remove`)
        .set(csrf)
        .send({ confirm: group.id })
        .expect(403);
      await owner.agent
        .post(`${update}/remove`)
        .set(csrf)
        .send({ confirm: group.id })
        .expect(204);
      expect((await owner.agent.get(path)).body.group).toBeNull();
      await owner.agent
        .post(groups)
        .set(csrf)
        .send({ ...input, kind: 'versions' })
        .expect(204);
      expect((await owner.agent.get(path)).body.group.kind).toBe('versions');
      for (const [id, content] of [
        [first.id, image],
        [second.id, alternate],
      ] as const) {
        const original = await owner.agent
          .get(`${prefix}/media/${id}/original`)
          .expect(200);
        expect(original.body).toEqual(content);
      }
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
      await second.agent.get(`${prefix}/media/${left.id}/original`).expect(403);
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
      await mkdir(join(storage.root, 'metadata'), { recursive: true });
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
        `SELECT sidecar_key, media_id FROM import_entries
          WHERE owner_id = $1 AND job_id = $2
            AND entry_kind = 'media' AND sidecar_key IS NOT NULL`,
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
        .send({ title: 'Ajeno', revision: 0 })
        .expect(403);
      await owner.agent
        .patch(route)
        .set(csrf)
        .send({
          title: 'Cambios de prueba',
          revision: 0,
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
        .expect(403);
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
        .expect(403);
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
      await owner.agent
        .get(`${prefix}/media/${media.id}/activity`)
        .expect(200)
        .expect(({ body }) => {
          expect(body.items).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                action: 'referenceRemoved',
                changes: {
                  referenceRemoved: {
                    before: { id: a, kind: 'album', name: 'Primero' },
                    after: null,
                  },
                },
              }),
            ]),
          );
        });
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
        await new MediaManagement1760000004000().up(runner);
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
          'INSERT INTO media (id, owner_id, sha256, sort_at, metadata) VALUES ($1, $2, $3, now(), $4)',
          [
            media,
            owner.id,
            sha256,
            {
              capturedAt: {
                instant: '1999-01-01T03:00:00Z',
                localTime: '1998-12-31T22:00:00',
              },
              title: null,
            },
          ],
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
        const migration = new MediaOrganization1760000014000();
        await migration.up(runner);
        const reviewMigration = new MetadataReview1760000015000();
        await reviewMigration.up(runner);
        const queueMigration = new MediaReviewQueue1760000016000();
        await queueMigration.up(runner);
        expect(
          await runner.query(
            'SELECT photos_capture_key(metadata) AS capture, metadata_revision FROM media WHERE id = $1',
            [media],
          ),
        ).toEqual([{ capture: '1998-12-31T22:00:00', metadata_revision: 0 }]);
        expect(
          await runner.query(`
          SELECT has_table_privilege('photos_app', 'media_tags', 'DELETE') AS "removeTag",
            has_table_privilege('photos_app', 'media_tag_memberships', 'INSERT') AS "addMembership",
            has_table_privilege('photos_app', 'media_metadata_history', 'INSERT') AS "appendHistory",
            has_table_privilege('photos_app', 'media_metadata_history', 'UPDATE') AS "rewriteHistory",
            has_table_privilege('photos_app', 'media_metadata_batches', 'DELETE') AS "removeBatch"
        `),
        ).toEqual([
          {
            removeTag: true,
            addMembership: true,
            appendHistory: true,
            rewriteHistory: false,
            removeBatch: true,
          },
        ]);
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
        expect(
          await runner.query(`
          SELECT has_table_privilege('photos_app', 'media_metadata_batches', 'UPDATE') AS "rewriteBatch",
          has_table_privilege('photos_app', 'media_metadata_history', 'DELETE') AS "removeHistory"
        `),
        ).toEqual([{ rewriteBatch: false, removeHistory: false }]);
        const [{ id: expired, current }]: [{ id: string; current: string }] =
          await runner.query(
            "SELECT uuidv7(interval '-8 days') AS id, uuidv7() AS current",
          );
        await runner.query(
          "INSERT INTO media_metadata_batches(owner_id,id,fingerprint,result,expires_at) VALUES ($1,$2,'expired','{}',now() - interval '1 day')",
          [owner.id, expired],
        );
        await runner.query(
          `GRANT USAGE ON SCHEMA ${schema} TO photos_app; GRANT SELECT, UPDATE ON media TO photos_app; SET LOCAL ROLE photos_app`,
        );
        const scoped: Pick<DataSource, 'transaction'> = {
          transaction: runner.manager.transaction.bind(runner.manager),
        };
        expect(
          await applyMetadataBatch(scoped, storage, owner.id, {
            operationId: current,
            targets: [{ id: media, revision: 0 }],
            changes: { title: null },
          }),
        ).toEqual({ items: [{ id: media, status: 'unchanged' }] });
        expect(
          await runner.query(
            'SELECT id FROM media_metadata_batches WHERE id = $1',
            [expired],
          ),
        ).toEqual([]);
        await runner.query('RESET ROLE');
        expect(
          await runner.query(`
          SELECT has_table_privilege('photos_app', 'media_review_resume', 'SELECT') AS read,
            has_table_privilege('photos_app', 'media_review_resume', 'INSERT') AS insert,
            has_table_privilege('photos_app', 'media_review_resume', 'UPDATE') AS update,
            has_table_privilege('photos_app', 'media_review_resume', 'DELETE') AS delete
        `),
        ).toEqual([{ read: true, insert: true, update: true, delete: false }]);
        await queueMigration.down(runner);
        await reviewMigration.down(runner);
        await migration.down(runner);
        expect(
          await runner.query('SELECT sha256 FROM media WHERE id = $1', [media]),
        ).toEqual([{ sha256 }]);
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
      await move(outsider.agent, second, null).expect(403);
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
      await concurrent
        .patch(`${prefix}/family/mode`)
        .set(csrf)
        .send({ admin: true })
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

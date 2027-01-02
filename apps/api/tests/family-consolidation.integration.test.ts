import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import request from 'supertest';
import { expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config/env.js';
import { makeDataSource } from '../src/database/data-source.js';
import { lockFamily } from '../src/modules/family/scope.js';
import { registerOriginal } from '../src/modules/media/catalog.js';
import { processNextGeocode } from '../src/modules/media/geocoding.js';
import { reviewGpsBatch } from '../src/modules/media/gps-repair.js';
import { recoverLegacyCatalog } from '../src/modules/media/recover-legacy.js';
import {
  indexSimilarities,
  processNext,
} from '../src/modules/processing/worker.js';
import { initializeVolume } from '../src/modules/storage/volume.js';
import { historicalMigrations } from './fixtures/history.js';
import { LocalMapRecognition1760000029000 } from './fixtures/migrations/1760000029000-local-map-recognition.js';
import { migrateTestDatabase } from './migrate-test-db.js';

const url = process.env.TEST_DATABASE_URL;
const prefix = '/api/v1';
const origin = 'http://localhost:5173';
const csrf = { Origin: origin, 'X-CSRF-Protection': '1' };
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAANSURBVBhXY2Bg+P8fAAMCAf/Jsq3uAAAAAElFTkSuQmCC',
  'base64',
);

it.skipIf(!url || process.env.METADATA_TEST_TOOLS !== '1')(
  'consolida la galería familiar y modera aportaciones y solicitudes',
  async () => {
    if (!url || new URL(url).pathname !== '/photos_test')
      throw new Error('Se requiere photos_test.');
    const adminDb = await makeDataSource({
      DATABASE_URL: url,
      DB_POOL_MAX: 3,
    }).initialize();
    const testDatabase = `photos_family_http_${randomUUID().replaceAll('-', '')}`;
    const testUrl = new URL(url);
    testUrl.pathname = `/${testDatabase}`;
    await adminDb.query(`CREATE DATABASE "${testDatabase}"`);
    const root = await mkdtemp(join(tmpdir(), 'photos-family-'));
    const storage = { root, volumeId: randomUUID(), maxBytes: 1024 * 1024 };
    const config = readConfig({
      NODE_ENV: 'test',
      DATABASE_URL: testUrl.href,
      WEB_ORIGINS: origin,
      PHOTOS_PHOTON_URL: 'http://places.example.test',
      LOG_LEVEL: 'silent',
      JWT_SECRET: randomBytes(32).toString('base64url'),
      MEDIA_ROOT: root,
      MEDIA_VOLUME_ID: storage.volumeId,
      MEDIA_MAX_BYTES: String(storage.maxBytes),
    });
    const db = await makeDataSource(config).initialize();
    const connection = new URL(testUrl);
    connection.searchParams.set('options', '-c role=photos_app');
    const restricted = makeDataSource({
      ...config,
      DATABASE_URL: connection.href,
    });
    try {
      await initializeVolume(storage);
      await db.query(
        'DO $role$ BEGIN CREATE ROLE photos_app; EXCEPTION WHEN duplicate_object THEN NULL; END $role$',
      );
      await migrateTestDatabase(db);
      await db.query(
        'UPDATE family_registration SET enabled = true WHERE singleton',
      );
      const grants = await readFile(
        new URL(
          '../../../infrastructure/postgres/photos-app-grants.sql',
          import.meta.url,
        ),
        'utf8',
      );
      await restricted.initialize();
      const { app } = createApp(config, restricted);
      await request(app).get(`${prefix}/ready`).expect(503);
      await db.query(grants);
      await request(app).get(`${prefix}/ready`).expect(200);
      expect(await restricted.query('SELECT current_user AS role')).toEqual([
        { role: 'photos_app' },
      ]);
      expect(await indexSimilarities(restricted)).toBe(0);
      await db.query(
        'REVOKE UPDATE (media_id) ON similarity_queue FROM photos_app',
      );
      await request(app).get(`${prefix}/ready`).expect(503);
      await db.query(grants);
      await request(app).get(`${prefix}/ready`).expect(200);
      await db.query('REVOKE USAGE ON SCHEMA family_scope FROM photos_app');
      await request(app).get(`${prefix}/ready`).expect(503);
      await db.query(grants);
      await request(app).get(`${prefix}/ready`).expect(200);
      const create = async (name: string) => {
        const agent = request.agent(app);
        const credentials = {
          email: `${randomUUID()}@example.test`,
          password: 'passphrase-test-only',
        };
        await agent
          .post(`${prefix}/auth/web/register`)
          .set(csrf)
          .send({ ...credentials, name })
          .expect(204);
        const [user] = await db.query('SELECT id FROM users WHERE email = $1', [
          credentials.email,
        ]);
        const login = () =>
          agent
            .post(`${prefix}/auth/web/login`)
            .set(csrf)
            .send(credentials)
            .expect(204);
        return { agent, id: user.id as string, login, credentials };
      };
      const admin = await create('Administración');
      const first = await create('Primer miembro');
      const second = await create('Segundo miembro');
      const withoutFolders = await create('Miembro sin carpeta');
      await db.query(
        "UPDATE users SET state = 'active',role = 'ADMIN' WHERE id = $1",
        [admin.id],
      );
      await admin.login();
      await admin.agent.get(`${prefix}/family/accounts`).expect(403);
      await admin.agent
        .patch(`${prefix}/family/mode`)
        .set(csrf)
        .send({ admin: true })
        .expect(204);
      for (const member of [first, second, withoutFolders]) {
        await admin.agent
          .post(`${prefix}/family/accounts/${member.id}`)
          .set(csrf)
          .send({ action: 'approve' })
          .expect(204);
        await member.login();
      }
      await first.agent
        .patch(`${prefix}/family/mode`)
        .set(csrf)
        .send({ admin: true })
        .expect(403);
      await admin.agent
        .patch(`${prefix}/family/members/${admin.id}`)
        .set(csrf)
        .send({ role: 'reader' })
        .expect(409);
      const folder = async (name: string) =>
        (
          await admin.agent
            .post(`${prefix}/albums/folders`)
            .set(csrf)
            .send({ name })
            .expect(201)
        ).body.id as string;
      const left = await folder('Primera carpeta');
      const right = await folder('Segunda carpeta');
      const invisible = await folder('Carpeta sin acceso');
      const grant = (
        user: string,
        changes: { id: string; level: 'view' | 'organize' | null }[],
        agent = admin.agent,
      ) =>
        agent
          .patch(`${prefix}/family/accounts/${user}/access`)
          .set(csrf)
          .send({ changes, confirm: true })
          .expect(204);
      await grant(first.id, [
        { id: left, level: 'organize' },
        { id: right, level: 'view' },
      ]);
      await grant(second.id, [{ id: right, level: 'view' }]);
      const child = (
        await first.agent
          .post(`${prefix}/albums/folders`)
          .set(csrf)
          .send({ name: 'Carpeta interna', folderId: left })
          .expect(201)
      ).body.id as string;
      const album = (
        await first.agent
          .post(`${prefix}/albums`)
          .set(csrf)
          .send({ name: 'Álbum interno', folderId: child })
          .expect(201)
      ).body.id as string;
      await first.agent
        .get(`${prefix}/albums/organization?folderId=${child}`)
        .expect(200);
      await first.agent.get(`${prefix}/albums/${album}`).expect(200);
      await second.agent.get(`${prefix}/albums/${album}`).expect(404);
      await first.agent
        .get(`${prefix}/albums/organization?folderId=${invisible}`)
        .expect(404);
      await second.agent
        .post(`${prefix}/albums/folders`)
        .set(csrf)
        .send({ name: 'Intento', folderId: right })
        .expect(403);
      for (const member of [first, second, withoutFolders]) {
        await member.agent
          .post(`${prefix}/media/upload`)
          .set(csrf)
          .set('Content-Type', 'application/octet-stream')
          .set('X-Photos-Filename', 'recuerdo.png')
          .set('X-Photos-Upload-Id', randomUUID())
          .send(image)
          .expect(202);
        const own = await member.agent
          .get(`${prefix}/family/my-contributions`)
          .expect(200);
        expect(own.body.items).toHaveLength(1);
        expect(own.body.items[0].state).toBe('pending');
        expect(
          (await member.agent.get(`${prefix}/media`).expect(200)).body.items,
        ).toEqual([]);
        expect(
          (await member.agent.get(`${prefix}/media/timeline`).expect(200)).body,
        ).toEqual({ months: [], undated: 0 });
      }
      const pending = (
        await admin.agent.get(`${prefix}/family/contributions`).expect(200)
      ).body.items as { id: string }[];
      expect(pending).toHaveLength(3);
      await admin.agent
        .post(`${prefix}/family/contributions/review`)
        .set(csrf)
        .send({
          ids: pending.map(({ id }) => id),
          action: 'approve',
          folders: [left, right],
          confirm: true,
        })
        .expect(204);
      const gallery = async (member: typeof first, length: number) => {
        const response = await member.agent.get(`${prefix}/media`).expect(200);
        expect(response.body.items).toHaveLength(length);
        return response.body.items[0]?.id as string;
      };
      const photo = await gallery(first, 1);
      if (!photo) throw new Error('Falta el recuerdo de prueba.');
      expect(
        (await first.agent.get(`${prefix}/media/timeline`).expect(200)).body,
      ).toEqual({ months: [], undated: 1 });
      expect(
        (await withoutFolders.agent.get(`${prefix}/media/timeline`).expect(200))
          .body,
      ).toEqual({ months: [], undated: 0 });
      const state = async () =>
        (await admin.agent.get(`${prefix}/family`).expect(200)).body;
      const binding = (contextId: string) => ({
        'X-Photos-Context': contextId,
      });
      const initial = await state();
      const accounts = () =>
        db.query(
          'SELECT id, last_access FROM users WHERE id=$1 UNION ALL SELECT id, last_access FROM users WHERE id=$2 ORDER BY id',
          [first.id, second.id],
        );
      const beforeAccess = await accounts();
      const select = (contextId: string, userId?: string) =>
        admin.agent
          .patch(`${prefix}/family/mode`)
          .set({ ...csrf, ...binding(contextId) })
          .send({ admin: !userId, userId })
          .expect(204);
      await first.agent.get(`${prefix}/family/mode/accounts`).expect(403);
      await admin.agent
        .get(`${prefix}/family/mode/accounts`)
        .set(binding(initial.contextId))
        .query({ q: first.credentials.email })
        .expect(200)
        .expect(({ body }) => {
          expect(body).toEqual([expect.objectContaining({ id: first.id })]);
        });
      await select(initial.contextId, first.id);
      const asFirst = await state();
      expect(asFirst).toMatchObject({
        admin: false,
        canSwitch: true,
        represented: { id: first.id },
      });
      expect(
        (await admin.agent.get(`${prefix}/users/me`).expect(200)).body.id,
      ).toBe(admin.id);
      const represented = { ...csrf, ...binding(asFirst.contextId) };
      for (const endpoint of [
        '/media',
        '/media?q=recuerdo',
        '/media?view=favorites',
        '/albums/organization',
        `/albums/organization?folderId=${child}`,
        `/albums/${album}`,
        '/family/my-contributions',
        '/family/my-removals',
      ]) {
        const normal = await first.agent.get(prefix + endpoint).expect(200);
        const acting = await admin.agent
          .get(prefix + endpoint)
          .set(represented)
          .expect(200);
        expect(acting.body).toEqual(normal.body);
      }
      await admin.agent
        .get(`${prefix}/media`)
        .set(binding(initial.contextId))
        .expect(409);
      await admin.agent.get(`${prefix}/media`).expect(409);
      await admin.agent
        .get(`${prefix}/family/accounts`)
        .set(represented)
        .expect(403);
      await admin.agent
        .get(`${prefix}/auth/sessions`)
        .set(represented)
        .expect(403);
      await admin.agent
        .post(`${prefix}/users/me/password`)
        .set(represented)
        .send({})
        .expect(403);
      await admin.agent
        .patch(`${prefix}/media/${photo}`)
        .set(represented)
        .send({ favorite: true })
        .expect(200);
      expect(
        (await first.agent.get(`${prefix}/media?view=favorites`).expect(200))
          .body.items,
      ).toHaveLength(1);
      expect(
        (await second.agent.get(`${prefix}/media?view=favorites`).expect(200))
          .body.items,
      ).toHaveLength(0);
      expect(
        await db.query(
          'SELECT actor_id, target_id FROM family_admin_history WHERE action LIKE $1',
          ['represented_write PATCH %'],
        ),
      ).toEqual([{ actor_id: admin.id, target_id: first.id }]);
      await admin.agent
        .post(`${prefix}/auth/sessions/${randomUUID()}/revoke`)
        .set(represented)
        .expect(403);
      const { body: representedFolder } = await admin.agent
        .post(`${prefix}/albums/folders`)
        .set(represented)
        .send({ name: 'Carpeta en representación', folderId: left })
        .expect(201);
      await admin.agent
        .post(`${prefix}/albums/folders`)
        .set(represented)
        .send({ name: 'Fuera del permiso Organizar', folderId: right })
        .expect(403);
      const { body: representedAlbum } = await admin.agent
        .post(`${prefix}/albums`)
        .set(represented)
        .send({
          name: 'Álbum en representación',
          folderId: representedFolder.id,
        })
        .expect(201);
      await admin.agent
        .post(`${prefix}/albums/${representedAlbum.id}/items`)
        .set(represented)
        .send({ action: 'add', ids: [photo] })
        .expect(204);
      await admin.agent
        .patch(`${prefix}/albums/folders/${representedFolder.id}`)
        .set(represented)
        .send({ name: 'Carpeta reorganizada' })
        .expect(204);
      await admin.agent
        .patch(`${prefix}/albums/${representedAlbum.id}`)
        .set(represented)
        .send({ name: 'Álbum reorganizado' })
        .expect(200);
      await first.agent
        .get(`${prefix}/albums/${representedAlbum.id}`)
        .expect(200)
        .expect(({ body }) => expect(body.name).toBe('Álbum reorganizado'));
      await second.agent
        .get(`${prefix}/albums/${representedAlbum.id}`)
        .expect(404);
      const uploadId = randomUUID();
      await admin.agent
        .post(`${prefix}/media/upload`)
        .set(represented)
        .set('Content-Type', 'application/octet-stream')
        .set('X-Photos-Filename', 'representacion.png')
        .set('X-Photos-Upload-Id', uploadId)
        .send(image)
        .expect(202);
      const sha256 = createHash('sha256').update(image).digest('hex');
      expect(
        await db.query(
          'SELECT user_id, sha256, state FROM family_contributions WHERE source_key = $1',
          [`upload:${uploadId}`],
        ),
      ).toEqual([{ user_id: first.id, sha256, state: 'pending' }]);
      expect(
        await db.query(
          'SELECT actor_id, target_id FROM family_admin_history WHERE action = ANY($1)',
          [
            [
              'represented_write POST /api/v1/media/upload',
              'represented_write POST /api/v1/albums/folders',
              'represented_write POST /api/v1/albums/',
              `represented_write POST /api/v1/albums/${representedAlbum.id}/items`,
              `represented_write PATCH /api/v1/albums/folders/${representedFolder.id}`,
              `represented_write PATCH /api/v1/albums/${representedAlbum.id}`,
            ],
          ],
        ),
      ).toEqual(
        Array.from({ length: 6 }, () => ({
          actor_id: admin.id,
          target_id: first.id,
        })),
      );
      const otherAdminSession = request.agent(app);
      await otherAdminSession
        .post(`${prefix}/auth/web/login`)
        .set(csrf)
        .send(admin.credentials)
        .expect(204);
      await otherAdminSession
        .patch(`${prefix}/family/mode`)
        .set(csrf)
        .send({ admin: true })
        .expect(204);
      await grant(first.id, [{ id: left, level: null }], otherAdminSession);
      await first.agent.get(`${prefix}/albums/${album}`).expect(404);
      await admin.agent
        .get(`${prefix}/albums/${album}`)
        .set(represented)
        .expect(404);
      await grant(
        first.id,
        [{ id: left, level: 'organize' }],
        otherAdminSession,
      );
      const [{ id: libraryId }] = await db.query(
        'SELECT id FROM libraries WHERE personal_owner IS NULL',
      );
      const gate = db.createQueryRunner();
      await gate.startTransaction();
      const waiting = async (count: number) => {
        await vi.waitFor(
          async () => {
            const [locks] = await db.query(
              `SELECT count(*)::integer AS total FROM pg_stat_activity
             WHERE datname=current_database() AND wait_event_type='Lock' AND wait_event='advisory'`,
            );
            expect(locks.total).toBe(count);
          },
          { timeout: 5000 },
        );
      };
      try {
        await lockFamily(gate.manager, libraryId);
        const switching = admin.agent
          .patch(`${prefix}/family/mode`)
          .set(represented)
          .send({ admin: false, userId: second.id })
          .then((response) => response);
        await waiting(1);
        const writing = admin.agent
          .patch(`${prefix}/media/${photo}`)
          .set(represented)
          .send({ favorite: false })
          .then((response) => response);
        await waiting(2);
        await gate.commitTransaction();
        const [changed, stale] = await Promise.all([switching, writing]);
        expect(changed.status).toBe(204);
        expect(stale.status).toBe(409);
        expect(
          (await first.agent.get(`${prefix}/media?view=favorites`).expect(200))
            .body.items,
        ).toHaveLength(1);
      } finally {
        if (gate.isTransactionActive) await gate.rollbackTransaction();
        await gate.release();
      }
      const asSecond = await state();
      await admin.agent
        .get(`${prefix}/albums/${album}`)
        .set(binding(asSecond.contextId))
        .expect(404);
      await admin.agent
        .patch(`${prefix}/media/${photo}`)
        .set(represented)
        .send({ favorite: false })
        .expect(409);
      await db.query("UPDATE users SET state='suspended' WHERE id=$1", [
        second.id,
      ]);
      await admin.agent
        .get(`${prefix}/media`)
        .set(binding(asSecond.contextId))
        .expect(409);
      const recovered = await state();
      expect(recovered).toMatchObject({
        role: 'administrator',
        admin: false,
        represented: null,
      });
      await db.query("UPDATE users SET state='active' WHERE id=$1", [
        second.id,
      ]);
      expect(await accounts()).toEqual(beforeAccess);
      await select(recovered.contextId);
      await otherAdminSession
        .patch(`${prefix}/family/mode`)
        .set(csrf)
        .send({ admin: false, userId: first.id })
        .expect(204);
      const expiredContext = (
        await otherAdminSession.get(`${prefix}/family`).expect(200)
      ).body.contextId;
      await db.query(
        "UPDATE sessions SET expires_at = now() - interval '1 minute' WHERE family_context_id = $1",
        [expiredContext],
      );
      await otherAdminSession
        .get(`${prefix}/media`)
        .set(binding(expiredContext))
        .expect(401);
      await first.agent
        .patch(`${prefix}/media/${photo}`)
        .set(csrf)
        .send({ favorite: false })
        .expect(200);
      const { body: detail } = await admin.agent
        .get(`${prefix}/media/${photo}`)
        .expect(200);
      await admin.agent
        .patch(`${prefix}/media/${photo}`)
        .set(csrf)
        .send({
          revision: detail.revision,
          location: { latitude: 6.25, longitude: -75.57, altitude: null },
        })
        .expect(200);
      const settings = {
        tiles: 'local',
        theme: 'system',
        allowTiles: false,
        geocoder: 'photon',
        allowGeocoding: true,
        automatic: false,
      };
      const legacySettings = db.createQueryRunner();
      await legacySettings.connect();
      try {
        await new LocalMapRecognition1760000029000().down(legacySettings);
      } finally {
        await legacySettings.release();
      }
      db.migrations.push(new LocalMapRecognition1760000029000());
      await db.query('ALTER TABLE map_preferences DROP COLUMN automatic_since');
      await expect(
        db.query(
          'UPDATE map_preferences SET automatic=$1, automatic_since=CASE WHEN $1 AND NOT automatic THEN now() ELSE automatic_since END WHERE singleton',
          [false],
        ),
      ).rejects.toMatchObject({ driverError: { code: '42703' } });
      await admin.agent
        .patch(`${prefix}/media/maps/settings`)
        .set(csrf)
        .send({
          ...settings,
          geocoder: 'none',
          allowGeocoding: false,
        })
        .expect(500);
      await migrateTestDatabase(db);
      await admin.agent
        .patch(`${prefix}/media/maps/settings`)
        .set(csrf)
        .send({
          ...settings,
          tiles: 'openfreemap',
          theme: 'dark',
          allowTiles: true,
          geocoder: 'none',
          allowGeocoding: false,
          recognizeLocal: true,
        })
        .expect(204);
      await admin.agent
        .get(`${prefix}/media/maps/settings`)
        .expect(200)
        .expect(({ body }) => {
          expect(body).toMatchObject({
            tiles: 'openfreemap',
            theme: 'dark',
            allowTiles: true,
            recognizeLocal: true,
            allowGeocoding: false,
          });
        });
      await admin.agent
        .get(`${prefix}/media/maps/asset`)
        .query({ path: '/unexpected.json' })
        .expect(404);
      await first.agent
        .get(`${prefix}/media/maps/check`)
        .query({ service: 'tiles' })
        .expect(403);
      await admin.agent
        .patch(`${prefix}/media/maps/settings`)
        .set(csrf)
        .send({
          ...settings,
          geocoder: 'none',
          allowGeocoding: false,
        })
        .expect(204);
      await first.agent
        .patch(`${prefix}/media/maps/settings`)
        .set(csrf)
        .send(settings)
        .expect(403);
      await admin.agent
        .get(`${prefix}/media/maps/asset`)
        .query({ path: '/styles/liberty' })
        .expect(403);
      await admin.agent
        .get(`${prefix}/media/maps/search`)
        .query({ q: 'Medellín' })
        .expect(403);
      const noExternal = vi.spyOn(globalThis, 'fetch');
      try {
        await admin.agent
          .get(`${prefix}/media/maps/check`)
          .query({ service: 'tiles' })
          .expect(409);
        await admin.agent
          .get(`${prefix}/media/maps/check`)
          .query({ service: 'geocoding' })
          .expect(409);
        expect(await processNextGeocode(restricted)).toBe(true);
        expect(noExternal).not.toHaveBeenCalled();
      } finally {
        noExternal.mockRestore();
      }
      await first.agent
        .get(`${prefix}/media/${photo}/map-location`)
        .expect(200)
        .expect(({ body }) => {
          expect(body.candidates).toEqual([]);
          expect(body.label).toMatchObject({
            name: 'Cerca de Medellín',
            country: 'Colombia',
            municipality: null,
            street: null,
            source: 'natural-earth',
          });
        });
      await withoutFolders.agent
        .get(`${prefix}/media/${photo}/map-location`)
        .expect(404);
      await first.agent.get(`${prefix}/media/maps/gps-audit`).expect(403);
      await admin.agent
        .get(`${prefix}/media/maps/gps-audit`)
        .query({ status: 'manual' })
        .expect(200)
        .expect(({ body }) => {
          expect(body.items).toEqual([
            expect.objectContaining({
              id: photo,
              statuses: expect.arrayContaining(['manual', 'located']),
            }),
          ]);
        });
      await first.agent
        .get(`${prefix}/media/maps/hierarchy`)
        .query({ path: JSON.stringify(['Colombia']) })
        .expect(200)
        .expect(({ body }) => {
          expect(body).toEqual([
            expect.objectContaining({ name: 'Cerca de Medellín', count: 1 }),
          ]);
        });
      const fetch = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              features: [
                {
                  geometry: { coordinates: [-75.57, 6.25] },
                  properties: {
                    name: 'Medellín',
                    city: 'Medellín',
                    state: 'Antioquia',
                    country: 'Colombia',
                    type: 'city',
                  },
                },
              ],
            }),
          ),
      );
      vi.stubGlobal('fetch', fetch);
      try {
        await admin.agent
          .patch(`${prefix}/media/maps/settings`)
          .set(csrf)
          .send(settings)
          .expect(204);
        await admin.agent
          .post(`${prefix}/media/maps/backfill`)
          .set(csrf)
          .send({})
          .expect(204);
        expect(
          await processNextGeocode(restricted, config.PHOTOS_PHOTON_URL),
        ).toBe(true);
        const [last] = await db.query(
          "SELECT count(*)::integer AS total FROM geocode_cache WHERE provider NOT LIKE 'natural-earth-%'",
        );
        expect(last.total).toBe(1);
        await db.query(
          "UPDATE media_geocodes SET status='pending', label=NULL, available_at=now()",
        );
        expect(
          await processNextGeocode(restricted, config.PHOTOS_PHOTON_URL),
        ).toBe(true);
        expect(fetch).toHaveBeenCalledOnce();
        const location = await first.agent
          .get(`${prefix}/media/${photo}/map-location`)
          .expect(200);
        expect(location.body.label).toMatchObject({
          municipality: 'Medellín',
          region: 'Antioquia',
        });
        await withoutFolders.agent
          .get(`${prefix}/media/${photo}/map-location`)
          .expect(404);
        const hierarchy = await first.agent
          .get(`${prefix}/media/maps/hierarchy`)
          .expect(200);
        expect(hierarchy.body).toEqual([
          expect.objectContaining({ name: 'Colombia', count: 1 }),
        ]);
        const search = await first.agent
          .get(`${prefix}/media`)
          .query({ q: 'Medellín' })
          .expect(200);
        expect(search.body.items).toHaveLength(1);
      } finally {
        vi.unstubAllGlobals();
      }
      const observed = (
        await admin.agent
          .get(`${prefix}/media/${photo}/map-location`)
          .expect(200)
      ).body;
      expect(observed.candidates).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            source: 'user',
            latitude: 6.25,
            longitude: -75.57,
          }),
        ]),
      );
      const shifted = {
        latitude: 6.25000081,
        longitude: -75.57000092,
        altitude: null,
      };
      await admin.agent
        .patch(`${prefix}/media/${photo}`)
        .set(csrf)
        .send({ revision: observed.revision, location: shifted })
        .expect(200);
      const relabeled = (
        await admin.agent
          .get(`${prefix}/media/${photo}/map-location`)
          .expect(200)
      ).body;
      expect(relabeled.location).toMatchObject(shifted);
      expect(relabeled.label.source).toBe('natural-earth');
      expect(await processNext(restricted, storage)).toBe('ready');
      expect(await indexSimilarities(restricted)).toBe(1);
      expect(await indexSimilarities(restricted)).toBe(0);
      await first.agent
        .get(`${prefix}/media/${photo}/derivatives/thumbnail`)
        .expect('Cache-Control', 'private, no-store')
        .expect(200);
      await admin.agent.get(`${prefix}/media/${photo}/original`).expect(200);
      const effective = await admin.agent
        .get(`${prefix}/family/accounts/${second.id}/access`)
        .expect(200);
      expect(effective.body.visibleCount).toBe(1);
      expect(effective.body.photos).toEqual([
        { id: photo, name: 'recuerdo.png' },
      ]);
      expect(
        (
          await first.agent.get(`${prefix}/media?timeline=all`).expect(200)
        ).body.items.map(({ id }: { id: string }) => id),
      ).toEqual([photo]);
      expect(
        (await first.agent.get(`${prefix}/media?q=recuerdo`).expect(200)).body
          .items,
      ).toHaveLength(1);
      expect(
        (await second.agent.get(`${prefix}/media?folder=${left}`).expect(200))
          .body.items,
      ).toEqual([]);
      await second.agent.get(`${prefix}/MEDIA/Management/`).expect(403);
      expect(await gallery(second, 1)).toBe(photo);
      const tags = `${prefix}/media/tags`;
      const { body: tag } = await admin.agent
        .post(tags)
        .set(csrf)
        .send({ name: 'Viaje' })
        .expect(201);
      await admin.agent
        .patch(`${prefix}/media/${photo}`)
        .set(csrf)
        .send({
          revision: relabeled.revision,
          tags: {
            action: 'add',
            selection: [{ id: tag.id, revision: tag.revision }],
          },
        })
        .expect(200);
      expect(
        (await admin.agent.get(tags).expect(200)).body.items,
      ).toMatchObject([{ id: tag.id, count: 1 }]);
      const preview = await admin.agent
        .get(`${tags}/${tag.id}/removal`)
        .expect(200);
      expect(preview.body.count).toBe(1);
      await first.agent.get(`${tags}/${tag.id}/removal`).expect(403);
      await admin.agent
        .post(`${tags}/${tag.id}/remove`)
        .set(csrf)
        .send({ confirmation: preview.body.confirmation })
        .expect(204);
      expect(
        await db.query(
          "SELECT actor_id FROM media_metadata_history WHERE changes->'tags' ? 'removed'",
        ),
      ).toEqual([{ actor_id: admin.id }]);
      expect(
        (await admin.agent.get(`${prefix}/media/photo-groups`).expect(200)).body
          .items,
      ).toEqual([]);
      expect(
        (await first.agent.get(`${prefix}/media/${photo}/similar`).expect(200))
          .body.group,
      ).toBeNull();
      await gallery(withoutFolders, 0);
      await grant(first.id, [{ id: left, level: null }]);
      expect(await gallery(first, 1)).toBe(photo);
      await first.agent.get(`${prefix}/albums/${album}`).expect(404);
      await grant(first.id, [{ id: left, level: 'organize' }]);
      await first.agent
        .post(`${prefix}/albums/${album}/items`)
        .set(csrf)
        .send({ action: 'add', ids: [photo] })
        .expect(204);
      const activity = await admin.agent
        .get(`${prefix}/media/${photo}/activity`)
        .expect(200);
      expect(activity.body.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ action: 'referenceAdded' }),
        ]),
      );
      await first.agent.get(`${prefix}/media/${photo}/references`).expect(200);
      await first.agent.get(`${prefix}/media/${photo}/access`).expect(403);
      await admin.agent.get(`${prefix}/media/${photo}/origin`).expect(200);
      await admin.agent.get(`${prefix}/media/${photo}/access`).expect(200);
      const audience = await admin.agent
        .post(`${prefix}/family/destinations/audience`)
        .set(csrf)
        .send({ folders: [left, right] })
        .expect(200);
      expect(audience.body.viewers).toBeGreaterThan(0);
      await first.agent.get(`${prefix}/media/${photo}/original`).expect(403);
      await first.agent
        .patch(`${prefix}/media/${photo}`)
        .set(csrf)
        .send({ title: 'Global', revision: 1 })
        .expect(403);
      await first.agent
        .patch(`${prefix}/media/${photo}`)
        .set(csrf)
        .send({ favorite: true })
        .expect(200);
      expect(
        (await second.agent.get(`${prefix}/media?view=favorites`).expect(200))
          .body.items,
      ).toEqual([]);
      const removal = () =>
        first.agent
          .post(`${prefix}/media/${photo}/request-removal`)
          .set(csrf)
          .send({})
          .expect(204);
      const decision = async (body: { action: string; folders?: string[] }) => {
        const [pending] = (
          await admin.agent.get(`${prefix}/family/removals`).expect(200)
        ).body;
        const { body: references } = await admin.agent
          .get(`${prefix}/family/removals/${pending.id}/references`)
          .expect(200);
        await admin.agent
          .post(`${prefix}/family/removals/${pending.id}`)
          .set(csrf)
          .send({
            ...body,
            ...(body.action === 'trash' && {
              folders: references.folders.map(({ id }: { id: string }) => id),
              albums: references.albums.map(({ id }: { id: string }) => id),
            }),
            confirm: true,
          })
          .expect(204);
      };
      await select((await state()).contextId, first.id);
      const removalContext = (await state()).contextId;
      await admin.agent
        .post(`${prefix}/media/${photo}/request-removal`)
        .set({ ...csrf, ...binding(removalContext) })
        .send({})
        .expect(204);
      await gallery(first, 0);
      await first.agent.get(`${prefix}/media/${photo}`).expect(404);
      await first.agent
        .get(`${prefix}/media/${photo}/map-location`)
        .expect(404);
      const [ownRemoval] = (
        await first.agent.get(`${prefix}/family/my-removals`).expect(200)
      ).body;
      const ownPreview =
        prefix +
        '/family/my-removals/' +
        ownRemoval.id +
        '/preview?thumbnail=1';
      await first.agent
        .get(ownPreview)
        .expect('Cache-Control', 'private, no-store')
        .expect(200);
      await admin.agent
        .get(`${ownPreview}&_context=${removalContext}`)
        .expect(200);
      await second.agent.get(ownPreview).expect(404);
      await gallery(second, 1);
      await select(removalContext);
      await decision({ action: 'reject' });
      await gallery(first, 1);
      await removal();
      await decision({ action: 'resolve', folders: [left] });
      await gallery(first, 1);
      await grant(first.id, [
        { id: left, level: null },
        { id: right, level: null },
      ]);
      await first.agent
        .get(`${prefix}/media/${photo}/derivatives/thumbnail`)
        .expect(404);
      await first.agent.get(ownPreview).expect(404);
      await admin.agent
        .patch(`${prefix}/auth/applications/accounts/${admin.id}`)
        .set(csrf)
        .send({ application: 'photos', enabled: true })
        .expect(204);
      await admin.agent
        .patch(`${prefix}/family/mode`)
        .set(csrf)
        .send({ admin: false })
        .expect(204);
      await gallery(admin, 0);
      await admin.agent.get(`${prefix}/media/${photo}/original`).expect(403);
      await admin.agent
        .patch(`${prefix}/family/mode`)
        .set(csrf)
        .send({ admin: true })
        .expect(204);
      await second.agent
        .post(`${prefix}/media/${photo}/request-removal`)
        .set(csrf)
        .send({})
        .expect(204);
      await decision({ action: 'trash' });
      await gallery(second, 0);
      expect(
        (
          await admin.agent.get(`${prefix}/media?view=trash`).expect(200)
        ).body.items.map(({ id }: { id: string }) => id),
      ).toContain(photo);
      const [objects] = await db.query(
        'SELECT count(*)::integer AS count FROM media_objects WHERE sha256 = $1',
        [createHash('sha256').update(image).digest('hex')],
      );
      expect(objects.count).toBe(1);
      const clip = join(root, 'clip.mp4');
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=blue:s=32x32:d=0.4',
        '-vf',
        'format=yuv420p',
        '-c:v',
        'libx264',
        '-y',
        clip,
      ]);
      const upload = await admin.agent
        .post(`${prefix}/media/upload`)
        .set(csrf)
        .set('Content-Type', 'application/octet-stream')
        .set('X-Photos-Filename', 'recuerdo.mp4')
        .set('X-Photos-Upload-Id', randomUUID())
        .send(await readFile(clip))
        .expect(201);
      const video = upload.body.id;
      expect(await processNext(db, storage)).toBe('ready');
      await admin.agent
        .post(`${prefix}/family/references`)
        .set(csrf)
        .send({ photos: [video], folders: [right], confirm: true })
        .expect(204);
      await second.agent
        .get(`${prefix}/media/${video}/derivatives/video`)
        .set('Range', 'bytes=0-63')
        .expect('Content-Type', /^video\/mp4/)
        .expect(206);
      await second.agent.get(`${prefix}/media/${video}/original`).expect(403);
      await db.query('INSERT INTO libraries(id,personal_owner) VALUES($1,$1)', [
        first.id,
      ]);
      const legacyPhoto = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=',
        'base64',
      );
      const historical = await registerOriginal(db, storage, {
        ownerId: first.id,
        sourceKey: 'history',
        originalName: 'legado.png',
        input: Readable.from([legacyPhoto]),
      });
      await db.query('UPDATE media SET favorite = true WHERE id = $1', [
        historical.id,
      ]);
      expect(
        await recoverLegacyCatalog(db, storage, admin.id, first.id),
      ).toEqual({ recovered: 1 });
      expect(
        await recoverLegacyCatalog(db, storage, admin.id, first.id),
      ).toEqual({ recovered: 0 });
      expect(
        await db.query(
          'SELECT favorite.user_id FROM family_favorites favorite JOIN media item ON item.id = favorite.media_id WHERE item.sha256 = $1',
          [createHash('sha256').update(legacyPhoto).digest('hex')],
        ),
      ).toEqual([{ user_id: first.id }]);
      expect(
        (await admin.agent.get(`${prefix}/media?q=legado`).expect(200)).body
          .items,
      ).toHaveLength(1);
      expect(
        (await first.agent.get(`${prefix}/media?q=legado`).expect(200)).body
          .items,
      ).toEqual([]);
      await first.agent
        .post(`${prefix}/users/me/password`)
        .set(csrf)
        .send({
          currentPassword: first.credentials.password,
          newPassword: '2048',
        })
        .expect(204);
      first.credentials.password = '2048';
      await first.login();
      for (const member of [first, second]) {
        await admin.agent
          .patch(`${prefix}/family/members/${member.id}`)
          .set(csrf)
          .send({ role: 'administrator' })
          .expect(204);
        await member.agent
          .patch(`${prefix}/family/mode`)
          .set(csrf)
          .send({ admin: true })
          .expect(401);
        await member.login();
        const password = 'new-admin-passphrase';
        await member.agent
          .post(`${prefix}/users/me/password`)
          .set(csrf)
          .send({
            currentPassword: member.credentials.password,
            newPassword: '1234',
          })
          .expect(400);
        await member.agent
          .post(`${prefix}/users/me/password`)
          .set(csrf)
          .send({
            currentPassword: member.credentials.password,
            newPassword: password,
          })
          .expect(204);
        member.credentials.password = password;
        await member.login();
        await member.agent
          .patch(`${prefix}/family/mode`)
          .set(csrf)
          .send({ admin: true })
          .expect(204);
      }
      const jpeg = join(root, 'gps-test.jpg');
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-threads',
        '1',
        '-filter_threads',
        '1',
        '-f',
        'lavfi',
        '-i',
        'color=blue:s=16x16',
        '-frames:v',
        '1',
        jpeg,
      ]);
      execFileSync('exiftool', [
        '-overwrite_original',
        '-GPSLatitude=33 51 24.12',
        '-GPSLatitudeRef=S',
        '-GPSLongitude=151 12 46.8',
        '-GPSLongitudeRef=E',
        jpeg,
      ]);
      const gpsBytes = await readFile(jpeg);
      const gpsHash = createHash('sha256').update(gpsBytes).digest('hex');
      const uploadGps = await admin.agent
        .post(`${prefix}/media/upload`)
        .set(csrf)
        .set('Content-Type', 'application/octet-stream')
        .set('X-Photos-Filename', 'gps-test.jpg')
        .set('X-Photos-Upload-Id', randomUUID())
        .send(gpsBytes)
        .expect(201);
      const gpsId = uploadGps.body.id as string;
      const retained = (
        await admin.agent
          .get(`${prefix}/media/${gpsId}/map-location`)
          .expect(200)
      ).body.location;
      expect(retained.latitude).toBeCloseTo(-33.8567, 9);
      expect(retained.longitude).toBeCloseTo(151.213, 9);
      await db.query(
        `UPDATE public.media SET metadata = jsonb_set(jsonb_set(metadata,'{location}','null'),'{candidates,location}','[]') WHERE id=$1`,
        [gpsId],
      );
      const gpsPreview = await reviewGpsBatch(db, storage, admin.id, null, 25);
      expect(gpsPreview.findings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: gpsId,
            result: 'repairable',
            before: null,
            after: retained,
          }),
        ]),
      );
      expect('confirmation' in gpsPreview).toBe(true);
      if (!('confirmation' in gpsPreview) || !gpsPreview.confirmation)
        throw new Error('Falta la confirmación de GPS.');
      await expect(
        reviewGpsBatch(db, storage, admin.id, null, 25, '0'.repeat(64)),
      ).rejects.toThrow('cambió');
      const applied = await reviewGpsBatch(
        db,
        storage,
        admin.id,
        null,
        25,
        gpsPreview.confirmation,
      );
      expect(applied).toMatchObject({ changed: [gpsId], skipped: [] });
      expect(
        (
          await admin.agent
            .get(`${prefix}/media/${gpsId}/map-location`)
            .expect(200)
        ).body.location,
      ).toEqual(retained);
      expect(
        createHash('sha256')
          .update(
            (
              await admin.agent
                .get(`${prefix}/media/${gpsId}/original`)
                .expect(200)
            ).body,
          )
          .digest('hex'),
      ).toBe(gpsHash);
      const appliedRevision = (
        await admin.agent
          .get(`${prefix}/media/${gpsId}/map-location`)
          .expect(200)
      ).body.revision;
      const manualEdit = await admin.agent
        .patch(`${prefix}/media/${gpsId}`)
        .set(csrf)
        .send({
          revision: appliedRevision,
          location: {
            latitude: 48.856600123,
            longitude: 2.352200123,
            altitude: null,
          },
        })
        .expect(200);
      expect(
        (await reviewGpsBatch(db, storage, admin.id, null, 25)).findings,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: gpsId, result: 'manual' }),
        ]),
      );
      await admin.agent
        .patch(`${prefix}/media/${gpsId}`)
        .set(csrf)
        .send({ revision: manualEdit.body.revision, restoreLocation: true })
        .expect(200);
      expect(
        (
          await admin.agent
            .get(`${prefix}/media/${gpsId}/map-location`)
            .expect(200)
        ).body.location,
      ).toEqual(retained);
      await db.query("UPDATE users SET state = 'suspended' WHERE id = $1", [
        admin.id,
      ]);
      const outcomes = await Promise.all(
        [first, second].map((member) =>
          member.agent
            .patch(`${prefix}/family/members/${member.id}`)
            .set(csrf)
            .send({ role: 'reader' }),
        ),
      );
      expect(outcomes.map(({ status }) => status).sort()).toEqual([204, 409]);
      await db.query("UPDATE users SET state = 'active' WHERE id = $1", [
        admin.id,
      ]);
    } finally {
      if (restricted.isInitialized) await restricted.destroy();
      await db.destroy();
      await adminDb.query(`DROP DATABASE "${testDatabase}"`);
      await adminDb.destroy();
      await rm(root, { recursive: true, force: true });
    }
  },
  60_000,
);

it.skipIf(!url)(
  'reutiliza el catálogo histórico único al actualizar desde la fase 11',
  async () => {
    if (!url || new URL(url).pathname !== '/photos_test')
      throw new Error('Se requiere photos_test.');
    const db = await makeDataSource({
      DATABASE_URL: url,
      DB_POOL_MAX: 4,
    }).initialize();
    const database = `photos_family_upgrade_${randomUUID().replaceAll('-', '')}`;
    const location = new URL(url);
    location.pathname = `/${database}`;
    const config = { DATABASE_URL: location.href, DB_POOL_MAX: 4 };
    const omitted = new Set([
      'FamilyAccountPermissions1760000023000',
      'FamilyConsolidation1760000024000',
      'FamilyRuntimeCleanup1760000025000',
      'FamilyVisibilitySets1760000026000',
      'FamilySessionContext1760000030000',
      'Documents1760000031000',
      'ApplicationAccess1760000032000',
      'Home1760000033000',
      'EcosystemCompletion1760000034000',
      'HomeFinance1760000035000',
      'HomeRecipeImages1760000036000',
      'CloseFamilyRegistration1760000046000',
      'UploadLimits1760000047000',
    ]);
    const before = makeDataSource(config).setOptions({
      migrations: historicalMigrations
        .map((Migration) => new Migration())
        .filter((migration) => !omitted.has(migration.constructor.name))
        .map((migration) => migration.constructor),
    });
    const after = makeDataSource(config).setOptions({
      migrations: historicalMigrations,
    });
    await db.query(`CREATE DATABASE "${database}"`);
    try {
      await before.initialize();
      await before.runMigrations();
      const admin = randomUUID();
      const media = randomUUID();
      const hash = createHash('sha256').update(image).digest('hex');
      await before.query(
        "INSERT INTO users (id,email,name,password_hash,role) VALUES ($1,'migrate@example.test','Admin histórico','fixture','ADMIN')",
        [admin],
      );
      await before.query(
        "INSERT INTO media_objects (owner_id,sha256,size_bytes,mime) VALUES ($1,$2,$3,'image/png')",
        [admin, hash, image.length],
      );
      await before.query(
        'INSERT INTO media (id,owner_id,sha256,sort_at,metadata) VALUES ($1,$2,$3,now(),\'{"originalName":"histórico.png"}\')',
        [media, admin, hash],
      );
      await before.destroy();
      await after.initialize();
      await after.runMigrations();
      expect(
        await after.query(
          'SELECT id FROM libraries WHERE personal_owner IS NULL',
        ),
      ).toEqual([{ id: admin }]);
      expect(await after.query('SELECT id,owner_id,sha256 FROM media')).toEqual(
        [{ id: media, owner_id: admin, sha256: hash }],
      );
      expect(
        await after.query('SELECT * FROM family_root_permissions'),
      ).toEqual([]);
    } finally {
      if (before.isInitialized) await before.destroy();
      if (after.isInitialized) await after.destroy();
      await db.query(`DROP DATABASE "${database}"`);
      await db.destroy();
    }
  },
  30_000,
);

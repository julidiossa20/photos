import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config/env.js';
import { makeDataSource } from '../src/database/data-source.js';
import {
  exportLibrary,
  verifyLibraryExport,
} from '../src/modules/backup/library.js';
import { maintenanceCatalog } from '../src/modules/family/maintenance.js';
import { importTakeout } from '../src/modules/imports/takeout-import.js';
import { processNext } from '../src/modules/processing/worker.js';
import { inspectLibraryStorage } from '../src/modules/storage/reconcile.js';
import { initializeVolume } from '../src/modules/storage/volume.js';

const operation = process.argv[2];
const testUrl = new URL(process.env.TEST_DATABASE_URL ?? 'about:blank');
const recoveryRoot = process.env.PHOTOS_RECOVERY_TEST_ROOT;
const local =
  testUrl.hostname === '127.0.0.1' && recoveryRoot && isAbsolute(recoveryRoot);
if (
  process.env.METADATA_TEST_TOOLS !== '1' ||
  (testUrl.hostname !== 'db-test' && !local) ||
  (testUrl.pathname !== '/photos_test' &&
    !(local && testUrl.pathname === '/photos_recovery_test')) ||
  (operation !== 'prepare' && operation !== 'verify')
)
  throw new Error(
    'El ensayo requiere db-test aislado o PostgreSQL de pruebas local con PHOTOS_RECOVERY_TEST_ROOT.',
  );

const prepare = operation === 'prepare';
const base = local ? recoveryRoot : '/tmp/photos-recovery';
const recordPath = join(base, 'fixture.json');
const origin = 'http://localhost:5173';
const prefix = '/api/v1';
const csrf = { Origin: origin, 'X-CSRF-Protection': '1' };
const credentials = {
  email: 'recovery@example.test',
  password: 'synthetic-recovery-password',
};
const memberCredentials = {
  email: 'recovery-member@example.test',
  password: 'synthetic-member-password',
};
const sha256 = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
type RecoveryRecord = {
  volumeId: string;
  album: string;
  hashes: Record<string, string>;
  documents: Record<string, string>;
};
const record: RecoveryRecord = prepare
  ? { volumeId: randomUUID(), album: '', hashes: {}, documents: {} }
  : (JSON.parse(await readFile(recordPath, 'utf8')) as RecoveryRecord);
if (!prepare) testUrl.pathname = '/photos_restore';
const storage = {
  root: join(base, prepare ? 'live' : 'restored'),
  volumeId: record.volumeId,
  maxBytes: 16 * 1024 ** 2,
};
const config = readConfig({
  NODE_ENV: 'test',
  DATABASE_URL: testUrl.toString(),
  WEB_ORIGINS: origin,
  LOG_LEVEL: 'silent',
  JWT_SECRET: randomBytes(32).toString('base64url'),
  MEDIA_ROOT: storage.root,
  MEDIA_VOLUME_ID: storage.volumeId,
  MEDIA_MAX_BYTES: String(storage.maxBytes),
  PHOTOS_ADMIN_EMAIL: credentials.email,
  PHOTOS_ADMIN_PASSWORD: credentials.password,
  REGISTRATION_ENABLED: '1',
});
const db = await makeDataSource(config).initialize();
const started = performance.now();
try {
  if (prepare) {
    await mkdir(storage.root, { recursive: true });
    await initializeVolume(storage);
    await db.runMigrations();
  }
  const app = createApp(config, db).app;
  const browser = request.agent(app);
  if (prepare)
    await browser
      .post(`${prefix}/auth/web/register`)
      .set(csrf)
      .send({ ...credentials, name: 'Biblioteca sintética' })
      .expect(204);
  await browser
    .post(`${prefix}/auth/web/login`)
    .set(csrf)
    .send(credentials)
    .expect(204);
  await browser
    .patch(`${prefix}/family/mode`)
    .set(csrf)
    .send({ admin: true })
    .expect(204);
  const profile = await browser.get(`${prefix}/users/me`).expect(200);
  const importedBy: string = profile.body.id;
  const ownerId = await maintenanceCatalog(db, importedBy);
  const member = request.agent(app);
  const loginMember = () =>
    member
      .post(`${prefix}/auth/web/login`)
      .set(csrf)
      .send(memberCredentials)
      .expect(204);
  const listing = async () =>
    (await browser.get(`${prefix}/media`).expect(200)).body.items as {
      id: string;
      originalName: string;
      description: string | null;
    }[];
  await browser.get(`${prefix}/ready`).expect(200);

  if (prepare) {
    const sources = join(base, 'input');
    const album = join(sources, 'Takeout', 'Google Fotos', 'Álbum sintético');
    await mkdir(album, { recursive: true });
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=blue:s=64x48',
      '-frames:v',
      '1',
      '-threads',
      '1',
      join(album, 'foto.png'),
    ]);
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=red:s=64x48:r=12',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440',
      '-t',
      '1',
      '-c:v',
      'libx264',
      '-threads',
      '1',
      '-c:a',
      'aac',
      join(album, 'video.mp4'),
    ]);
    await writeFile(
      join(album, 'foto.png.supplemental-metadata.json'),
      JSON.stringify({
        photoTakenTime: { timestamp: '1600000000' },
        description: 'Original sintético',
        geoData: { latitude: 0, longitude: 2 },
      }),
    );
    const result = await importTakeout(db, storage, {
      ownerId,
      importedBy,
      jobId: randomUUID(),
      parts: [sources],
    });
    assert.equal(result.completed, 2, JSON.stringify(result));
    const items = await listing();
    assert.equal(items.length, 2);
    for (const item of items)
      record.hashes[item.id] = sha256(
        await readFile(join(album, item.originalName)),
      );
    const photo = items.find(({ originalName }) => originalName === 'foto.png');
    assert.ok(photo);
    const detail = await browser.get(`${prefix}/media/${photo.id}`).expect(200);
    await browser
      .patch(`${prefix}/media/${photo.id}`)
      .set(csrf)
      .send({
        description: 'Corrección manual',
        revision: detail.body.revision,
      })
      .expect(200);
    await importTakeout(db, storage, {
      ownerId,
      importedBy,
      jobId: randomUUID(),
      parts: [sources],
    });
    assert.equal(
      (await listing()).find(({ id }) => id === photo.id)?.description,
      'Corrección manual',
    );
    await browser
      .patch(`${prefix}/family/registration`)
      .set(csrf)
      .send({ enabled: true })
      .expect(204);
    await member
      .post(`${prefix}/auth/web/register`)
      .set(csrf)
      .send({ ...memberCredentials, name: 'Familiar sintético' })
      .expect(204);
    const accounts = await browser.get(`${prefix}/family/accounts`).expect(200);
    const familyMember = accounts.body.accounts.find(
      ({ email }: { email: string }) => email === memberCredentials.email,
    );
    assert.ok(familyMember);
    await browser
      .post(`${prefix}/family/accounts/${familyMember.id}`)
      .set(csrf)
      .send({ action: 'approve' })
      .expect(204);
    await browser
      .patch(`${prefix}/auth/applications/accounts/${familyMember.id}`)
      .set(csrf)
      .send({ application: 'documents', enabled: true })
      .expect(204);
    const folder = await browser
      .post(`${prefix}/albums/folders`)
      .set(csrf)
      .send({
        name: 'Carpeta sintética',
        permissions: [{ id: familyMember.id, level: 'view' }],
      })
      .expect(201);
    const documentFolder = await browser
      .post(`${prefix}/documents/folders`)
      .set(csrf)
      .send({ name: 'Certificados sintéticos' })
      .expect(201);
    await browser
      .patch(`${prefix}/family/accounts/${familyMember.id}/access`)
      .set(csrf)
      .send({
        changes: [{ id: documentFolder.body.id, level: 'view' }],
        confirm: true,
      })
      .expect(204);
    const nested = await browser
      .post(`${prefix}/documents/folders`)
      .set(csrf)
      .send({ name: 'Digitalizaciones', parentId: documentFolder.body.id })
      .expect(201);
    const fixtures = new Map([
      ['Digitalizacion.png', await readFile(join(album, 'foto.png'))],
      [
        'Certificado.txt',
        Buffer.from('Certificado sintético para recuperación.'),
      ],
    ]);
    for (const [filename, bytes] of fixtures) {
      const { body } = await browser
        .post(`${prefix}/documents/upload?folder=${nested.body.id}`)
        .set(csrf)
        .set('Content-Type', 'application/octet-stream')
        .set('X-Photos-Filename', filename)
        .set('X-Photos-Upload-Id', randomUUID())
        .send(bytes)
        .expect(201);
      record.documents[body.id] = sha256(bytes);
      await browser
        .patch(`${prefix}/documents/${body.id}`)
        .set(csrf)
        .send({ tags: ['revisión sintética'] })
        .expect(204);
    }
    const [physical] = await db.query(
      'SELECT count(*)::int AS count FROM public.media_objects WHERE owner_id=$1',
      [ownerId],
    );
    assert.equal(physical.count, 3);
    const created = await browser
      .post(`${prefix}/albums`)
      .set(csrf)
      .send({ name: 'Recuperación sintética', folderId: folder.body.id })
      .expect(201);
    record.album = created.body.id;
    await browser
      .post(`${prefix}/albums/${record.album}/items`)
      .set(csrf)
      .send({ action: 'add', ids: items.map(({ id }) => id) })
      .expect(204);
    await loginMember();
    await member
      .patch(`${prefix}/media/${photo.id}`)
      .set(csrf)
      .send({ favorite: true })
      .expect(200);
    const tag = await browser
      .post(`${prefix}/media/tags`)
      .set(csrf)
      .send({ name: 'Recuperación sintética' })
      .expect(201);
    const edited = await browser.get(`${prefix}/media/${photo.id}`).expect(200);
    await browser
      .patch(`${prefix}/media/${photo.id}`)
      .set(csrf)
      .send({
        revision: edited.body.revision,
        tags: {
          action: 'add',
          selection: [{ id: tag.body.id, revision: tag.body.revision }],
        },
      })
      .expect(200);
    for (let index = 0; index < items.length; index++)
      assert.equal(await processNext(db, storage), 'ready');
    for (const item of items) {
      await browser
        .get(`${prefix}/media/${item.id}/derivatives/thumbnail`)
        .expect(200);
    }
    await exportLibrary(
      db,
      storage,
      ownerId,
      join(base, 'export-source'),
      importedBy,
    );
    await verifyLibraryExport(join(base, 'export-source'));
    await writeFile(recordPath, JSON.stringify(record), { flag: 'wx' });
    console.log(
      JSON.stringify({
        operation,
        items: items.length,
        documents: Object.keys(record.documents).length,
        fixtureMs: Math.round(performance.now() - started),
      }),
    );
  } else {
    assert.deepEqual(await inspectLibraryStorage(db, storage), {});
    await exportLibrary(
      db,
      storage,
      ownerId,
      join(base, 'export-restored'),
      importedBy,
    );
    await verifyLibraryExport(join(base, 'export-restored'));
    assert.deepEqual(
      await readFile(join(base, 'export-source', 'catalog.ndjson')),
      await readFile(join(base, 'export-restored', 'catalog.ndjson')),
    );
    const items = await listing();
    await loginMember();
    const documents = await member.get(`${prefix}/documents`).expect(200);
    assert.equal(
      documents.body.items.length,
      Object.keys(record.documents).length,
    );
    for (const [id, hash] of Object.entries(record.documents)) {
      const path = `${prefix}/documents/${id}`;
      await request(app).get(`${path}/original`).expect(401);
      const downloaded = await member.get(`${path}/original`).expect(200);
      assert.equal(sha256(downloaded.body), hash);
      const { body } = await member.get(path).expect(200);
      assert.deepEqual(body.tags, ['revisión sintética']);
      const history = await member.get(`${path}/history`).expect(200);
      assert.ok(
        history.body.some(
          ({ action }: { action: string }) => action === 'edited',
        ),
      );
    }
    const albumItems = await browser
      .get(`${prefix}/media`)
      .query({ album: record.album })
      .expect(200);
    assert.deepEqual(
      albumItems.body.items.map(({ id }: { id: string }) => id).sort(),
      Object.keys(record.hashes).sort(),
    );
    const memberAlbumItems = await member
      .get(`${prefix}/media`)
      .query({ album: record.album })
      .expect(200);
    assert.deepEqual(
      memberAlbumItems.body.items.map(({ id }: { id: string }) => id).sort(),
      Object.keys(record.hashes).sort(),
    );
    const photo = items.find(({ originalName }) => originalName === 'foto.png');
    assert.ok(photo);
    const favorites = await member
      .get(`${prefix}/media`)
      .query({ view: 'favorites' })
      .expect(200);
    assert.deepEqual(
      favorites.body.items.map(({ id }: { id: string }) => id),
      [photo.id],
    );
    await rename(
      join(storage.root, 'derivatives'),
      join(base, 'derivatives-from-backup'),
    );
    for (const item of items) {
      const path = `${prefix}/media/${item.id}`;
      await request(app).get(`${path}/original`).expect(401);
      const original = await browser
        .get(`${path}/original`)
        .buffer(true)
        .parse((res, callback) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => callback(null, Buffer.concat(chunks)));
        })
        .expect(200);
      assert.equal(sha256(original.body), record.hashes[item.id]);
      await browser
        .get(`${path}/original`)
        .set('Range', 'bytes=0-8')
        .expect(206);
      await browser.get(`${path}/derivatives/thumbnail`).expect(404);
      await browser.post(`${path}/retry`).set(csrf).expect(204);
      assert.equal(await processNext(db, storage), 'ready');
      await browser.get(`${path}/derivatives/thumbnail`).expect(200);
      await browser.get(`${path}/derivatives/preview`).expect(200);
    }
    assert.deepEqual(await inspectLibraryStorage(db, storage), {});
    console.log(
      JSON.stringify({
        operation,
        items: items.length,
        documents: Object.keys(record.documents).length,
        verificationMs: Math.round(performance.now() - started),
      }),
    );
  }
} finally {
  await db.destroy();
}

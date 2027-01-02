import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config/env.js';
import { initializeVolume } from '../src/modules/storage/volume.js';
import { testDatabaseTemplate } from './migrate-test-db.js';

const url = process.env.TEST_DATABASE_URL;
const prefix = '/api/v1';
const documents = `${prefix}/documents`;
const origin = 'http://localhost:5173';
const headers = { Origin: origin, 'X-CSRF-Protection': '1' };

it.skipIf(!url)(
  'sube archivos sueltos a la bandeja de entrada con la etiqueta de fecha del navegador',
  async () => {
    if (!url) throw new Error('Se requiere una base de pruebas dedicada.');
    const template = await testDatabaseTemplate(url);
    const fixture = await template.clone();
    const root = await mkdtemp(join(tmpdir(), 'photos-documents-upload-'));
    const volumeId = randomUUID();
    try {
      await initializeVolume({ root, volumeId, maxBytes: 1024 * 1024 });
      await fixture.db.query(
        'UPDATE family_registration SET enabled = true WHERE singleton',
      );
      const { app } = createApp(
        readConfig({
          NODE_ENV: 'test',
          DATABASE_URL: fixture.url,
          WEB_ORIGINS: origin,
          LOG_LEVEL: 'silent',
          JWT_SECRET: randomBytes(32).toString('base64url'),
          MEDIA_ROOT: root,
          MEDIA_VOLUME_ID: volumeId,
          MEDIA_MAX_BYTES: String(1024 * 1024),
        }),
        fixture.db,
      );
      const agent = request.agent(app);
      const account = {
        email: `${randomUUID()}@example.test`,
        password: 'passphrase-test-only',
      };
      await agent
        .post(`${prefix}/auth/web/register`)
        .set(headers)
        .send({ ...account, name: 'Administración' })
        .expect(204);
      await fixture.db.query(
        "UPDATE users SET state='active',role='ADMIN' WHERE email=$1",
        [account.email],
      );
      await agent
        .post(`${prefix}/auth/web/login`)
        .set(headers)
        .send(account)
        .expect(204);
      await agent
        .patch(`${prefix}/family/mode`)
        .set(headers)
        .send({ admin: true })
        .expect(204);
      const upload = (query: Record<string, string>, name: string) =>
        agent
          .post(`${documents}/upload?${new URLSearchParams(query)}`)
          .set(headers)
          .set('Content-Type', 'application/octet-stream')
          .set('X-Photos-Filename', name)
          .set('X-Photos-Upload-Id', randomUUID())
          .send(Buffer.from(`Contenido sintético de ${name}.`));
      // `toLocaleDateString('es')` produces slashes; they used to reject every loose file.
      const batch = {
        mode: 'inbox',
        batch: randomUUID(),
        batchLabel: 'Importación del 1/1/2027',
      };
      const first = (await upload(batch, 'recibo.txt').expect(201)).body.id;
      const second = (await upload(batch, 'factura.txt').expect(201)).body.id;
      await upload({ mode: 'folder' }, 'directo.txt').expect(400);
      const folders: { id: string; name: string; parentId: string | null }[] = (
        await agent.get(`${documents}/folders`).expect(200)
      ).body;
      const inbox = folders.filter(
        (folder) => folder.name === 'Bandeja de entrada' && !folder.parentId,
      );
      expect(inbox).toHaveLength(1);
      for (const id of [first, second])
        expect(
          (await agent.get(`${documents}/${id}`).expect(200)).body,
        ).toMatchObject({ folderId: inbox[0]?.id, organization: 'pending' });
      // PostgreSQL rejects bound values the SQL does not use, such as an unused time zone.
      for (const criterion of ['document', 'added', 'expiry']) {
        const query = { criterion, timeZone: 'Europe/Madrid' };
        for (const order of ['recent', 'date'])
          await agent
            .get(documents)
            .query({ ...query, order })
            .expect(200);
        await agent.get(`${documents}/periods`).query(query).expect(200);
      }
    } finally {
      await fixture.dispose();
      await template.dispose();
      await rm(root, { recursive: true, force: true });
    }
  },
  60_000,
);

import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config/env.js';
import { testDatabaseTemplate } from './migrate-test-db.js';

const url = process.env.TEST_DATABASE_URL;
const prefix = '/api/v1';
const origin = 'http://localhost:5173';
const headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const shift = (day: string, days: number) => {
  const axis = new Date(`${day}T12:00:00Z`);
  axis.setUTCDate(axis.getUTCDate() + days);
  return axis.toISOString().slice(0, 10);
};

it.skipIf(!url)(
  'entrega al teléfono los recordatorios del hogar con ids estables y solo a quien usa Home',
  async () => {
    if (!url) throw new Error('Se requiere una base de pruebas dedicada.');
    const template = await testDatabaseTemplate(url);
    const fixture = await template.clone();
    try {
      const { db } = fixture;
      await db.query(
        'UPDATE family_registration SET enabled = true WHERE singleton',
      );
      const config = readConfig({
        NODE_ENV: 'test',
        DATABASE_URL: fixture.url,
        WEB_ORIGINS: origin,
        LOG_LEVEL: 'silent',
        JWT_SECRET: randomBytes(32).toString('base64url'),
      });
      const { app } = createApp(config, db);
      async function register(name: string) {
        const agent = request.agent(app);
        const account = {
          email: `${randomUUID()}@example.test`,
          password: 'passphrase-test-only',
        };
        await agent
          .post(`${prefix}/auth/web/register`)
          .set(headers)
          .send({ ...account, name })
          .expect(204);
        const [{ id }] = await db.query('SELECT id FROM users WHERE email=$1', [
          account.email,
        ]);
        return {
          id: id as string,
          agent,
          login: () =>
            agent
              .post(`${prefix}/auth/web/login`)
              .set(headers)
              .send(account)
              .expect(204),
        };
      }
      const admin = await register('Administración');
      const member = await register('Miembro');
      await db.query(
        "UPDATE users SET state='active',role='ADMIN' WHERE id=$1",
        [admin.id],
      );
      await admin.login();
      await admin.agent
        .patch(`${prefix}/family/mode`)
        .set(headers)
        .send({ admin: true })
        .expect(204);
      await admin.agent
        .post(`${prefix}/family/accounts/${member.id}`)
        .set(headers)
        .send({ action: 'approve' })
        .expect(204);
      await member.login();

      const feedUrl = `${prefix}/home/reminders`;
      await request(app).get(feedUrl).expect(401);
      const denied = await member.agent.get(feedUrl).expect(403);
      expect(denied.body.error.code).toBe('APPLICATION_ACCESS_DENIED');

      const today = new Date().toISOString().slice(0, 10);
      const create = async (group: string, data: Record<string, unknown>) =>
        (
          await admin.agent
            .post(`${prefix}/home/${group}`)
            .set(headers)
            .send(data)
            .expect(201)
        ).body.id as string;
      const bill = await create('bills', {
        name: 'Luz sintética',
        amount: '98765',
        due: shift(today, 10),
        reminder_days: 2,
      });
      const event = await create('events', {
        title: 'Revisión',
        day: shift(today, 3),
      });
      const read = async () =>
        (await admin.agent.get(feedUrl).query({ today, days: 30 }).expect(200))
          .body as {
          version: string;
          items: { id: string; title: string; body: string; fireAt: string }[];
        };
      const first = await read();
      expect(first.items.map((item) => [item.id, item.fireAt])).toEqual([
        [`event:${event}`, `${shift(today, 3)}T08:00`],
        [`bill:${bill}:notice`, `${shift(today, 8)}T09:00`],
        [`bill:${bill}:due`, `${shift(today, 10)}T09:00`],
      ]);
      expect(JSON.stringify(first.items)).not.toContain('98765');
      expect(await read()).toEqual(first);

      await admin.agent
        .post(`${prefix}/home/bills/${bill}/pay`)
        .set(headers)
        .send({ day: today, method: 'Prueba' })
        .expect(204);
      const paid = await read();
      expect(paid.items.map((item) => item.id)).toEqual([`event:${event}`]);
      expect(paid.version).not.toBe(first.version);
      await admin.agent.get(feedUrl).query({ days: 0 }).expect(400);
    } finally {
      await fixture.dispose();
      await template.dispose();
    }
  },
);

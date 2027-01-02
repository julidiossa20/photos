import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
} from 'vitest';
import { createApp } from '../src/app.js';
import { type Config, readConfig } from '../src/config/env.js';
import { pruneSessions } from '../src/database/prune-sessions.js';
import { resetPassword } from '../src/modules/auth/account-management.js';
import { bootstrapAdmin } from '../src/modules/auth/bootstrap-admin.js';
import { refreshTokens, sessions } from '../src/modules/auth/entities.js';
import { users } from '../src/modules/users/entities.js';
import { CloseFamilyRegistration1760000046000 } from './fixtures/migrations/1760000046000-close-family-registration.js';
import { testDatabaseTemplate } from './migrate-test-db.js';

const file = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(file)) process.loadEnvFile(file);
const url = process.env.TEST_DATABASE_URL;
if (!url && process.env.CI === 'true') {
  throw new Error(
    'CI requiere TEST_DATABASE_URL para ejecutar la integración.',
  );
}
const prefix = '/api/v1';
const origin = 'http://localhost:5173';
const endpoint = (channel: string, action: string) =>
  `${prefix}/auth/${channel}/${action}`;
const csrf = { Origin: origin, 'X-CSRF-Protection': '1' };
let db: DataSource;
let app: Express;
let config: Config;

async function activate(email: string) {
  await db.query("UPDATE users SET state = 'active' WHERE email = $1", [email]);
}

function account() {
  const name = 'Cuenta de pruebas';
  const email = `${randomBytes(8).toString('hex')}@example.test`;
  const password = 'passphrase-test-only';
  return { name, email, password };
}

describe.skipIf(!url)('Sesiones con PostgreSQL', () => {
  let template: Awaited<ReturnType<typeof testDatabaseTemplate>>;
  let fixture: Awaited<ReturnType<typeof template.clone>>;
  beforeAll(async () => {
    if (!url) throw new Error('Se requiere photos_test.');
    template = await testDatabaseTemplate(url);
  });
  beforeEach(async () => {
    fixture = await template.clone();
    db = fixture.db;
    await db.query(
      'UPDATE family_registration SET enabled = true WHERE singleton',
    );
    config = readConfig({
      NODE_ENV: 'test',
      DATABASE_URL: fixture.url,
      WEB_ORIGINS: origin,
      LOG_LEVEL: 'silent',
      JWT_SECRET: randomBytes(32).toString('base64url'),
    });
    app = createApp(config, db).app;
  });
  afterEach(async () => fixture?.dispose());
  afterAll(async () => template?.dispose());

  it('conserva la pausa por identidad al recrear la API y permite otra identidad', async () => {
    const user = { ...account(), password: '2946' };
    const credentials = { email: user.email, password: user.password };
    const login = endpoint('web', 'login');
    await request(app)
      .post(endpoint('web', 'register'))
      .set(csrf)
      .send(user)
      .expect(204);
    await activate(user.email);
    for (let failure = 0; failure < 3; failure++)
      await request(app)
        .post(login)
        .set(csrf)
        .send({ email: user.email, password: '0000' })
        .expect(401);
    const recreated = createApp(config, db).app;
    await request(recreated)
      .post(login)
      .set(csrf)
      .send(credentials)
      .expect(429);
    await request(recreated)
      .post(login)
      .set(csrf)
      .send({ email: account().email, password: '0000' })
      .expect(401);
    await db.query(
      "UPDATE login_attempts SET allowed_at = now() - interval '1 second'",
    );
    await request(recreated)
      .post(login)
      .set(csrf)
      .send(credentials)
      .expect(204);
    const [remaining] = await db.query(
      'SELECT count(*)::integer AS total FROM login_attempts',
    );
    expect(remaining.total).toBe(1);
  });

  it('activa un único administrador, recupera cuentas familiares y cambia su propia clave desde el registro', async () => {
    const operator = account();
    const family = account();
    const previous = request.agent(app);
    const familyBrowser = request.agent(app);
    const initialPassword = 'first-admin-password';
    await previous
      .post(endpoint('web', 'register'))
      .set(csrf)
      .send(operator)
      .expect(204);
    await activate(operator.email);
    await previous
      .post(endpoint('web', 'login'))
      .set(csrf)
      .send({ email: operator.email, password: operator.password })
      .expect(204);
    const { body: existing } = await previous
      .get(`${prefix}/users/me`)
      .expect(200);
    const directory = await mkdtemp(join(tmpdir(), 'photos-admin-test-'));
    await db.query(
      'UPDATE family_registration SET enabled = false WHERE singleton',
    );
    const passwordFile = join(directory, 'password');
    let adminBrowser: ReturnType<typeof request.agent>;
    try {
      await writeFile(passwordFile, `${initialPassword}\n`, {
        mode: 0o600,
        flag: 'wx',
      });
      adminBrowser = request.agent(
        createApp(
          {
            ...config,
            PHOTOS_ADMIN_EMAIL: operator.email,
            PHOTOS_ADMIN_PASSWORD_FILE: passwordFile,
          },
          db,
        ).app,
      );
      const wrong = await adminBrowser
        .post(endpoint('web', 'register'))
        .set(csrf)
        .send(operator)
        .expect(403);
      expect(wrong.body.error.code).toBe('ADMIN_CREDENTIALS_INVALID');
      await previous.get(`${prefix}/users/me`).expect(200);
      await adminBrowser
        .post(endpoint('web', 'register'))
        .set(csrf)
        .send({ ...operator, password: initialPassword })
        .expect(204);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
    await previous.get(`${prefix}/users/me`).expect(401);
    await db.query(
      'UPDATE family_registration SET enabled = true WHERE singleton',
    );
    await familyBrowser
      .post(endpoint('web', 'register'))
      .set(csrf)
      .send(family)
      .expect(204);
    expect(
      await bootstrapAdmin(db, operator.email, async () => {
        throw new Error('No debe leer el secreto otra vez.');
      }),
    ).toBe(false);
    await adminBrowser
      .post(endpoint('web', 'login'))
      .set(csrf)
      .send({ email: operator.email, password: initialPassword })
      .expect(204);
    await adminBrowser
      .patch(`${prefix}/family/mode`)
      .set(csrf)
      .send({ admin: true })
      .expect(204);
    const [pending] = await db.query('SELECT id FROM users WHERE email = $1', [
      family.email,
    ]);
    await adminBrowser
      .post(`${prefix}/family/accounts/${pending.id}`)
      .set(csrf)
      .send({ action: 'approve' })
      .expect(204);
    const promoted = await adminBrowser.get(`${prefix}/users/me`).expect(200);
    expect(promoted.body).toMatchObject({ id: existing.id, role: 'ADMIN' });
    await expect(
      resetPassword(db, operator.email, 'password-from-maintenance'),
    ).rejects.toThrow('Crear cuenta');
    await adminBrowser.get(`${prefix}/users/me`).expect(200);
    await familyBrowser
      .post(endpoint('web', 'login'))
      .set(csrf)
      .send({ email: family.email, password: family.password })
      .expect(204);
    const list = `${prefix}/users/admin/accounts`;
    const { body: target } = await familyBrowser
      .get(`${prefix}/users/me`)
      .expect(200);
    await expect(
      db.getRepository(users).update({ id: target.id }, { role: 'ADMIN' }),
    ).rejects.toMatchObject({
      driverError: { code: '23505', constraint: 'users_single_admin_idx' },
    });
    const reset = `${list}/${target.id}/reset`;
    const newPassword = 'temporary-family-password';
    const valid = { currentPassword: initialPassword, newPassword };
    await familyBrowser.get(list).expect(403);
    await familyBrowser.post(reset).set(csrf).send(valid).expect(403);
    await adminBrowser.get(list).expect(200);
    await adminBrowser.post(reset).send(valid).expect(403);
    await adminBrowser
      .post(reset)
      .set(csrf)
      .send({ ...valid, currentPassword: 'wrong-password' })
      .expect(403);
    await adminBrowser.post(reset).set(csrf).send(valid).expect(204);
    await familyBrowser.get(`${prefix}/users/me`).expect(401);
    await familyBrowser
      .post(endpoint('web', 'login'))
      .set(csrf)
      .send({ email: family.email, password: newPassword })
      .expect(204);
    const privatePassword = 'family-private-password';
    await familyBrowser
      .post(`${prefix}/users/me/password`)
      .set(csrf)
      .send({ currentPassword: newPassword, newPassword: privatePassword })
      .expect(204);
    await familyBrowser
      .post(endpoint('web', 'login'))
      .set(csrf)
      .send({ email: family.email, password: privatePassword })
      .expect(204);

    const replacement = 'replacement-admin-password';
    const rotated = request.agent(
      createApp(
        readConfig({
          NODE_ENV: 'test',
          DATABASE_URL: url,
          WEB_ORIGINS: origin,
          JWT_SECRET: config.JWT_SECRET,
          LOG_LEVEL: 'silent',
          PHOTOS_ADMIN_EMAIL: operator.email,
          PHOTOS_ADMIN_PASSWORD: replacement,
        }),
        db,
      ).app,
    );
    const newCredentials = {
      ...operator,
      name: 'Otro nombre',
      password: replacement,
    };
    const register = endpoint('web', 'register');
    const login = endpoint('web', 'login');
    const wrongAgain = await rotated
      .post(register)
      .set(csrf)
      .send({ ...operator, password: initialPassword })
      .expect(403);
    expect(wrongAgain.body.error.code).toBe('ADMIN_CREDENTIALS_INVALID');
    await adminBrowser.get(`${prefix}/users/me`).expect(200);
    await rotated.post(register).send(newCredentials).expect(403);
    await rotated.post(register).set(csrf).send(newCredentials).expect(204);
    await adminBrowser.get(`${prefix}/users/me`).expect(401);
    await adminBrowser.post(endpoint('web', 'refresh')).set(csrf).expect(401);
    await rotated
      .post(login)
      .set(csrf)
      .send({ email: operator.email, password: initialPassword })
      .expect(401);
    await rotated
      .post(login)
      .set(csrf)
      .send({ email: operator.email, password: replacement })
      .expect(204);
    await rotated.post(register).set(csrf).send(newCredentials).expect(204);
    const recovered = await rotated.get(`${prefix}/users/me`).expect(200);
    expect(recovered.body).toMatchObject({
      id: existing.id,
      role: 'ADMIN',
      name: operator.name,
    });
    await db.query(
      'UPDATE family_registration SET enabled = true WHERE singleton',
    );
    const anotherFamily = account();
    const familyWithAdminConfigured = request.agent(
      createApp(
        {
          ...config,
          PHOTOS_ADMIN_EMAIL: operator.email,
          PHOTOS_ADMIN_PASSWORD: replacement,
        },
        db,
      ).app,
    );
    await familyWithAdminConfigured
      .post(register)
      .set(csrf)
      .send(anotherFamily)
      .expect(204);
    await familyWithAdminConfigured
      .post(register)
      .set(csrf)
      .send({ ...anotherFamily, password: replacement })
      .expect(204);
    await activate(anotherFamily.email);
    await familyWithAdminConfigured
      .post(login)
      .set(csrf)
      .send({ email: anotherFamily.email, password: replacement })
      .expect(401);
    await familyWithAdminConfigured
      .post(login)
      .set(csrf)
      .send({ email: anotherFamily.email, password: anotherFamily.password })
      .expect(204);
    const familyProfile = await familyWithAdminConfigured
      .get(`${prefix}/users/me`)
      .expect(200);
    expect(familyProfile.body).toMatchObject({
      email: anotherFamily.email,
      role: 'USER',
    });
    const profileChange = await rotated
      .post(`${prefix}/users/me/password`)
      .set(csrf)
      .send({
        currentPassword: replacement,
        newPassword: 'new-password-from-profile',
      })
      .expect(403);
    expect(profileChange.body.error.code).toBe('ADMIN_PASSWORD_MANAGED');
    const differentEmail = account();
    const secondSetup = request(
      createApp(
        {
          ...config,
          PHOTOS_ADMIN_EMAIL: differentEmail.email,
          PHOTOS_ADMIN_PASSWORD: replacement,
        },
        db,
      ).app,
    );
    await secondSetup
      .post(register)
      .set(csrf)
      .send({ ...differentEmail, password: replacement })
      .expect(409);
    expect(await db.getRepository(users).countBy({ role: 'ADMIN' })).toBe(1);
    expect(
      await db.getRepository(users).existsBy({ email: differentEmail.email }),
    ).toBe(false);
    await familyBrowser.get(`${prefix}/users/me`).expect(200);
  });

  it('inicia con el registro familiar cerrado, incluso si se actualiza un cierre anterior', async () => {
    const clean = await template.clone();
    try {
      const current = async () =>
        (
          await clean.db.query(
            'SELECT enabled FROM family_registration WHERE singleton',
          )
        )[0].enabled;
      expect(await current()).toBe(false);
      await clean.db.query(
        "DELETE FROM migrations WHERE name = 'CloseFamilyRegistration1760000046000'",
      );
      clean.db.migrations.push(new CloseFamilyRegistration1760000046000());
      await clean.db.runMigrations();
      expect(await current()).toBe(false);
    } finally {
      await clean.dispose();
    }
  });

  it('respeta el cierre familiar en web y Android', async () => {
    await db.query(
      'UPDATE family_registration SET enabled = false WHERE singleton',
    );
    const restricted = request(app);
    for (const channel of ['web', 'android']) {
      const response = await restricted
        .post(endpoint(channel, 'register'))
        .set(csrf)
        .send(account())
        .expect(403);
      expect(response.body.error.code).toBe('REGISTRATION_CLOSED');
    }
  });

  it('aísla la lista de sesiones, revoca un dispositivo y recupera una cuenta', async () => {
    const user = account();
    const guest = account();
    const first = request.agent(app);
    const second = request.agent(app);
    const outsider = request.agent(app);
    for (const [browser, person] of [
      [first, user],
      [outsider, guest],
    ] as const) {
      await browser
        .post(endpoint('web', 'register'))
        .set(csrf)
        .send(person)
        .expect(204);
    }
    await activate(user.email);
    await activate(guest.email);
    for (const [browser, person] of [
      [first, user],
      [second, user],
      [outsider, guest],
    ] as const) {
      await browser
        .post(endpoint('web', 'login'))
        .set(csrf)
        .send({ email: person.email, password: person.password })
        .expect(204);
    }
    const path = `${prefix}/auth/sessions`;
    const listed = await first.get(path).expect(200);
    expect(listed.body).toHaveLength(2);
    expect(listed.body[0].current).toBe(true);
    const remote = `${path}/${listed.body[1].id}/revoke`;
    await outsider.post(remote).set(csrf).expect(204);
    await second.get(path).expect(200);
    await first.post(remote).expect(403);
    await first.post(remote).set(csrf).expect(204);
    await second.get(path).expect(401);
    const profile = await first.get(`${prefix}/users/me`).expect(200);
    const nextPassword = 'replacement-test-only';
    await resetPassword(db, user.email.toUpperCase(), nextPassword);
    await first.get(path).expect(401);
    await first
      .post(endpoint('web', 'login'))
      .set(csrf)
      .send({ email: user.email, password: user.password })
      .expect(401);
    await first
      .post(endpoint('web', 'login'))
      .set(csrf)
      .send({ email: user.email, password: nextPassword })
      .expect(204);
    const events = await db.query(
      'SELECT action FROM account_audit WHERE user_id = $1 ORDER BY id',
      [profile.body.id],
    );
    expect(events).toEqual([
      { action: 'session_revoked' },
      { action: 'password_reset' },
    ]);
  });

  it('reserva el correo configurado si falta la contraseña de activación', async () => {
    const user = account();
    const browser = request.agent(
      createApp({ ...config, PHOTOS_ADMIN_EMAIL: user.email }, db).app,
    );
    const result = await browser
      .post(endpoint('web', 'register'))
      .set(csrf)
      .send(user)
      .expect(403);
    expect(result.body.error.code).toBe('ADMIN_SETUP_REQUIRED');
    expect(await db.getRepository(users).countBy({ email: user.email })).toBe(
      0,
    );
  });

  it('registra, autentica, consulta el perfil, renueva y cierra una sesión web', async () => {
    const { email, password, name } = account();
    const browser = request.agent(app);
    await browser.get(`${prefix}/ready`).expect(200);
    await browser
      .post(endpoint('web', 'register'))
      .set(csrf)
      .send({ email, password, name })
      .expect(204);
    await browser
      .post(endpoint('web', 'register'))
      .set(csrf)
      .send({ email, password, name })
      .expect(204);
    const wrong = await browser
      .post(endpoint('web', 'login'))
      .set(csrf)
      .send({ email, password: 'incorrect' })
      .expect(401);
    const unknown = await browser
      .post(endpoint('web', 'login'))
      .set(csrf)
      .send({ email: 'missing@example.test', password: 'incorrect' })
      .expect(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);

    await activate(email);
    const login = await browser
      .post(endpoint('web', 'login'))
      .set(csrf)
      .send({ email, password })
      .expect(204);
    const cookieHeaders = (
      login.headers['set-cookie'] as unknown as string[]
    ).join(' ');
    expect(cookieHeaders).toContain('HttpOnly');
    expect(cookieHeaders).toContain('SameSite=Strict');
    expect(cookieHeaders).toContain('Path=/api/v1/auth/web');

    const me = await browser.get(`${prefix}/users/me`).expect(200);
    expect(me.body).toEqual({
      id: expect.any(String),
      createdAt: expect.any(String),
      email,
      name,
      role: 'USER',
      passwordTemporary: false,
    });
    await browser.get(`${prefix}/users/admin`).expect(403);

    await browser.post(endpoint('web', 'refresh')).set(csrf).expect(204);
    await browser.post(endpoint('web', 'logout')).set(csrf).expect(204);
    await browser.get(`${prefix}/users/me`).expect(401);
    await browser.post(endpoint('web', 'refresh')).set(csrf).expect(401);
  });

  it('rota tokens Android y revoca toda la sesión ante reutilización concurrente', async () => {
    const { email, password, name } = account();
    const client = request(app);
    await client
      .post(endpoint('android', 'register'))
      .send({ email, password, name })
      .expect(204);
    await activate(email);
    const login = await client
      .post(endpoint('android', 'login'))
      .send({ email, password })
      .expect(200);
    expect(login.headers['set-cookie']).toBeUndefined();
    const access = (token: string) =>
      client.get(`${prefix}/users/me`).auth(token, { type: 'bearer' });
    await access(login.body.accessToken).expect(200);
    await client
      .get(`${prefix}/users/me`)
      .set('Cookie', `photos_access=${login.body.accessToken}`)
      .expect(401);
    const payload = { refreshToken: login.body.refreshToken };
    const rotated = await Promise.all([
      client.post(endpoint('android', 'refresh')).send(payload),
      client.post(endpoint('android', 'refresh')).send(payload),
    ]);
    // The WebView and background uploads may refresh at the same time.
    expect(rotated.map(({ status }) => status)).toEqual([200, 200]);
    const [successful, concurrent] = rotated;
    expect(successful?.body.refreshToken).not.toBe(payload.refreshToken);
    expect(concurrent?.body.refreshToken).not.toBe(
      successful?.body.refreshToken,
    );
    await access(successful?.body.accessToken).expect(200);
    await db.getRepository(refreshTokens).update(
      {
        hash: createHash('sha256').update(payload.refreshToken).digest('hex'),
      },
      { consumedAt: new Date(Date.now() - 31_000) },
    );
    await client.post(endpoint('android', 'refresh')).send(payload).expect(401);
    await access(successful?.body.accessToken).expect(401);
    await client
      .post(endpoint('android', 'refresh'))
      .send({ refreshToken: successful?.body.refreshToken })
      .expect(401);

    const next = await client
      .post(endpoint('android', 'login'))
      .send({ email, password })
      .expect(200);
    await client
      .post(endpoint('android', 'logout'))
      .send({ refreshToken: next.body.refreshToken })
      .expect(204);
    await access(next.body.accessToken).expect(401);
  });

  it('solo depura sesiones que superaron la retención y elimina sus tokens', async () => {
    const userId = randomUUID();
    await db.getRepository(users).insert({
      id: userId,
      email: account().email,
      name: 'Retención',
      passwordHash: 'solo-para-la-prueba-de-retencion',
    });
    try {
      const now = new Date();
      const week = 7 * 24 * 60 * 60 * 1000;
      const old = randomUUID();
      const recent = randomUUID();
      const active = randomUUID();
      await db.getRepository(sessions).insert([
        { id: old, userId, channel: 'web', expiresAt: new Date(+now - week) },
        {
          id: recent,
          userId,
          channel: 'web',
          expiresAt: new Date(+now - week + 1),
        },
        {
          id: active,
          userId,
          channel: 'android',
          expiresAt: new Date(+now + week),
          revokedAt: now,
        },
      ]);
      await db.getRepository(refreshTokens).insert(
        [old, recent, active].map((sessionId) => ({
          hash: randomBytes(32).toString('hex'),
          sessionId,
          consumedAt: now,
        })),
      );

      expect(await pruneSessions(db, { now, apply: false })).toMatchObject({
        candidates: 1,
      });
      expect(
        await db.getRepository(refreshTokens).countBy({ sessionId: old }),
      ).toBe(1);
      expect(await pruneSessions(db, { now, apply: true })).toMatchObject({
        deleted: 1,
      });
      expect(
        await db.getRepository(refreshTokens).countBy({ sessionId: old }),
      ).toBe(0);
      for (const sessionId of [recent, active]) {
        expect(
          await db.getRepository(refreshTokens).countBy({ sessionId }),
        ).toBe(1);
      }
    } finally {
      await db.getRepository(users).delete(userId);
    }
  });
});

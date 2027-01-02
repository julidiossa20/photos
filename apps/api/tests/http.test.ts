import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config/env.js';
import { makeDataSource } from '../src/database/data-source.js';
import { errorHandler } from '../src/middlewares/error-handler.js';
import { parseInput } from '../src/middlewares/validation.js';

const prefix = '/api/v1';
const origin = 'http://localhost:5173';
const config = readConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/photos_test',
  JWT_SECRET: randomBytes(32).toString('base64url'),
  WEB_ORIGINS: origin,
  LOG_LEVEL: 'silent',
});
const { app } = createApp(config, makeDataSource(config));

describe('API HTTP', () => {
  it('publica liveness y OpenAPI', async () => {
    const health = await request(app).get(`${prefix}/health`).expect(200);
    expect(health.body).toEqual({ status: 'ok' });
    expect(health.headers['x-request-id']).toBeTruthy();
    await request(app)
      .get(`${prefix}/openapi.json`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.paths['/auth/android/refresh']).toBeDefined();
        expect(
          body.paths['/android/builder/runner/heartbeat'].post.security,
        ).toEqual([{ builderRunner: [] }]);
      });
    await request(app).get(`${prefix}/docs/`).expect(200);
  });

  it('indica que PostgreSQL no está disponible', async () => {
    await request(app)
      .get(`${prefix}/ready`)
      .expect(503)
      .expect(({ body }) => {
        expect(body.error.code).toBe('NOT_READY');
      });
  });

  it('exige origen y cabecera CSRF en las operaciones web', async () => {
    await request(app)
      .post(`${prefix}/auth/web/logout`)
      .set('Origin', origin)
      .expect(403);
    await request(app)
      .post(`${prefix}/auth/web/logout`)
      .set('Origin', 'https://otro.invalid')
      .set('X-CSRF-Protection', '1')
      .expect(403);
    await request(app)
      .post(`${prefix}/auth/web/logout`)
      .set('Origin', origin)
      .set('X-CSRF-Protection', '1')
      .expect(204);
  });

  it('rechaza propiedades adicionales, query no admitida y JSON inválido', async () => {
    const csrf = { Origin: origin, 'X-CSRF-Protection': '1' };
    await request(app)
      .post(`${prefix}/auth/web/register`)
      .set(csrf)
      .send({
        name: 'Test',
        email: 'test@example.test',
        password: 'passphrase-testing',
        role: 'ADMIN',
      })
      .expect(400);
    await request(app).get(`${prefix}/health?unused=true`).expect(400);
    await request(app)
      .post(`${prefix}/auth/web/register`)
      .set(csrf)
      .type('json')
      .send('{')
      .expect(400);
    await request(app)
      .post(`${prefix}/auth/web/register`)
      .set(csrf)
      .send({ payload: 'a'.repeat(17_000) })
      .expect(413);
  });

  it('protege el perfil y normaliza errores', async () => {
    await request(app).get(`${prefix}/users/me`).expect(401);
    const response = await request(app)
      .get(`${prefix}/inexistente`)
      .expect(404);
    expect(response.body.error).toEqual({
      code: 'NOT_FOUND',
      message: expect.any(String),
      requestId: response.headers['x-request-id'],
    });
  });

  it('limita credenciales entre canales y deja disponible el resto de la API', async () => {
    const limitedApp = createApp(config, makeDataSource(config)).app;
    const client = request(limitedApp);
    for (let attempt = 0; attempt < 20; attempt++) {
      await client.post(`${prefix}/auth/android/login`).send({}).expect(400);
    }

    const denied = await client
      .post(`${prefix}/auth/web/register`)
      .set({ Origin: origin, 'X-CSRF-Protection': '1' })
      .send({})
      .expect(429);
    expect(denied.body.error.code).toBe('RATE_LIMITED');
    expect(denied.headers['retry-after']).toBeTruthy();
    await client.get(`${prefix}/health`).expect(200);
  });

  it('reserva el límite de la API aunque se soliciten muchas miniaturas', async () => {
    const client = request(createApp(config, makeDataSource(config)).app);
    const thumbnail = `${prefix}/media/27bbae87-60f5-4e31-bcff-cba666e27556/derivatives/thumbnail`;
    for (let attempt = 0; attempt < 301; attempt++) {
      await client.get(thumbnail).expect(503);
    }
    const preview = await client
      .head(thumbnail.replace(/thumbnail$/, 'preview'))
      .expect(503);
    expect(preview.headers['ratelimit-policy']).toContain('q=1200');
    const catalog = await client.get(`${prefix}/media`).expect(503);
    expect(catalog.headers['ratelimit-policy']).toContain('q=300');
    await client.get(`${prefix}/health`).expect(200);
  });

  it('limita renovaciones por IP entre canales detrás del proxy autorizado', async () => {
    const proxyConfig = { ...config, TRUSTED_PROXIES: ['loopback'] };
    const client = request(
      createApp(proxyConfig, makeDataSource(proxyConfig)).app,
    );
    const androidRefresh = `${prefix}/auth/android/refresh`;
    for (let attempt = 0; attempt < 60; attempt++) {
      await client
        .post(androidRefresh)
        .set('X-Forwarded-For', '192.0.2.14')
        .send({})
        .expect(401);
    }
    const denied = await client
      .post(`${prefix}/auth/web/refresh`)
      .set({
        'X-Forwarded-For': '192.0.2.14',
        Origin: origin,
        'X-CSRF-Protection': '1',
      })
      .expect(429);
    expect(denied.body.error.code).toBe('RATE_LIMITED');
    await client
      .post(androidRefresh)
      .set('X-Forwarded-For', '192.0.2.15')
      .send({})
      .expect(401);
    await client
      .post(`${prefix}/auth/android/login`)
      .set('X-Forwarded-For', '192.0.2.14')
      .send({})
      .expect(400);
  });

  it('ignora IP y HTTPS reenviados por un interlocutor ajeno a la lista de proxies', async () => {
    const production = {
      ...config,
      NODE_ENV: 'production' as const,
      TRUSTED_PROXIES: ['192.0.2.10'],
    };
    const client = request(
      createApp(production, makeDataSource(production)).app,
    );
    await client
      .post(`${prefix}/auth/android/refresh`)
      .set({
        'X-Forwarded-For': '192.0.2.50',
        'X-Forwarded-Proto': 'https',
      })
      .send({})
      .expect(403)
      .expect(({ body }) => {
        expect(body.error.code).toBe('HTTPS_REQUIRED');
      });
  });

  it('admite HTTP en producción solo para la sesión web del entorno localhost', async () => {
    const localOrigin = 'http://localhost:8080';
    const environment = {
      NODE_ENV: 'production',
      DATABASE_URL: config.DATABASE_URL,
      JWT_SECRET: config.JWT_SECRET,
      LOG_LEVEL: 'silent',
    };
    expect(() =>
      readConfig({
        ...environment,
        WEB_ORIGINS: `${localOrigin},https://photos.example.test`,
      }),
    ).toThrow(/WEB_ORIGINS/);
    const local = readConfig({ ...environment, WEB_ORIGINS: localOrigin });
    const client = request(createApp(local, makeDataSource(local)).app);
    const csrf = { Origin: localOrigin, 'X-CSRF-Protection': '1' };
    await client
      .post(`${prefix}/auth/web/logout`)
      .set({ ...csrf, Host: 'localhost:8080' })
      .expect(204);
    await client
      .post(`${prefix}/auth/web/logout`)
      .set({ ...csrf, Host: 'photos.example.test' })
      .expect(403);
    await client
      .post(`${prefix}/auth/android/logout`)
      .set('Host', 'localhost:8080')
      .expect(403);
  });

  it('solo confía en los proxies configurados, sin direcciones predeterminadas', async () => {
    const environment = {
      NODE_ENV: 'production',
      DATABASE_URL: config.DATABASE_URL,
      JWT_SECRET: config.JWT_SECRET,
      WEB_ORIGINS: 'https://photos.example.test',
      LOG_LEVEL: 'silent',
    };
    const standalone = readConfig(environment);
    expect(standalone.TRUSTED_PROXIES).toEqual([]);
    expect(standalone.TAKEOUT_INBOX).toBeUndefined();
    const client = request(
      createApp(standalone, makeDataSource(standalone)).app,
    );
    await client
      .post(`${prefix}/auth/android/refresh`)
      .set('X-Forwarded-Proto', 'https')
      .send({})
      .expect(403);
    expect(
      readConfig({ ...environment, TRUSTED_PROXIES: ' 10.20.0.10, ,fd00::10 ' })
        .TRUSTED_PROXIES,
    ).toEqual(['10.20.0.10', 'fd00::10']);
  });

  it('no habilita CORS para un origen desconocido', async () => {
    const denied = await request(app)
      .options(`${prefix}/users/me`)
      .set('Origin', 'https://otro.invalid')
      .set('Access-Control-Request-Method', 'GET');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    await request(app)
      .options(`${prefix}/users/me`)
      .set('Origin', 'https://localhost')
      .set('Access-Control-Request-Method', 'GET')
      .expect(204);
  });

  it('registra el motivo de un error interno sin enviarlo al cliente', async () => {
    const lines: string[] = [];
    const failing = express();
    failing.get('/', () => {
      throw Object.assign(new Error('fallo de conexión'), {
        name: 'QueryFailedError',
        query: 'SELECT secreto',
        parameters: ['dato-sensible'],
        driverError: { code: '08006' },
      });
    });
    failing.use(errorHandler(pino({}, { write: (line) => lines.push(line) })));
    const response = await request(failing).get('/').expect(500);
    expect(JSON.stringify(response.body)).not.toContain('fallo de conexión');
    const [entry] = lines.map((line) => JSON.parse(line));
    expect(entry).toMatchObject({
      errorType: 'QueryFailedError',
      errorMessage: 'fallo de conexión',
      errorCode: '08006',
    });
    expect(entry.stack).toContain('at ');
    expect(lines.join('')).not.toMatch(/secreto|dato-sensible/);
  });
  it('indica en un 400 qué campos se rechazaron y por qué', async () => {
    const form = express();
    form.use(express.json());
    form.post('/', (req) => {
      parseInput(
        z.strictObject({
          name: z.string().trim().min(1).max(5),
          seconds: z.number().int().min(3),
        }),
        req.body,
      );
    });
    form.use(errorHandler(pino({ level: 'silent' })));
    const { body } = await request(form)
      .post('/')
      .send({ name: '', seconds: 1 })
      .expect(400);
    expect(body.error).toMatchObject({
      code: 'INVALID_INPUT',
      issues: [
        { path: ['name'], message: 'Completa este campo.' },
        { path: ['seconds'], message: 'El mínimo permitido es 3.' },
      ],
    });
  });

  it('protege las cargas reanudables y la distribución de Android', async () => {
    await request(app)
      .options(`${prefix}/uploads/sessions/${randomUUID()}`)
      .set('Origin', 'https://localhost')
      .set('Access-Control-Request-Method', 'PUT')
      .set('Access-Control-Request-Headers', 'authorization,upload-offset')
      .expect(204)
      .expect('Access-Control-Allow-Methods', /PUT/)
      .expect('Access-Control-Allow-Headers', /Upload-Offset/);
    await request(app)
      .post(`${prefix}/uploads/sessions`)
      .set('Authorization', 'Bearer invalid')
      .send({})
      .expect(401);
    const releases = await mkdtemp(join(tmpdir(), 'photos-android-http-'));
    try {
      const options = {
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/photos_test',
        JWT_SECRET: randomBytes(32).toString('base64url'),
        WEB_ORIGINS: origin,
        LOG_LEVEL: 'silent',
        ANDROID_RELEASES_DIR: releases,
      };
      const closed = readConfig(options);
      const privateApp = createApp(closed, makeDataSource(closed)).app;
      await request(privateApp)
        .get(`${prefix}/android/release`)
        .expect(401)
        .expect(({ body }) => expect(body.error.code).toBe('UNAUTHORIZED'));
      await request(privateApp)
        .get(`${prefix}/android/release/apk`)
        .expect(401);
      const open = readConfig({ ...options, ANDROID_PUBLIC_DOWNLOAD: 'true' });
      const publicApp = createApp(open, makeDataSource(open)).app;
      await request(publicApp)
        .get(`${prefix}/android/release`)
        .expect(404)
        .expect(({ body }) =>
          expect(body.error.code).toBe('ANDROID_RELEASE_NOT_FOUND'),
        );
      await request(publicApp).post(`${prefix}/android/releases`).expect(401);
    } finally {
      await rm(releases, { recursive: true, force: true });
    }
  });
});

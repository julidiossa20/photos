import { randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mediaStreamLinkSchema, type UserProfile } from '@photos/shared';
import cookieParser from 'cookie-parser';
import express from 'express';
import pino from 'pino';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { unauthorized } from '../src/common/errors.js';
import { readConfig } from '../src/config/env.js';
import { errorHandler } from '../src/middlewares/error-handler.js';
import type { AuthService } from '../src/modules/auth/service.js';
import { mediaRoutes } from '../src/modules/media/routes.js';
import {
  mediaStreamKey,
  signStreamToken,
  verifyStreamToken,
} from '../src/modules/media/stream-links.js';
import {
  initializeVolume,
  type StorageSettings,
} from '../src/modules/storage/volume.js';

const prefix = '/api/v1';
const config = readConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/photos_test',
  JWT_SECRET: randomBytes(32).toString('base64url'),
  WEB_ORIGINS: 'http://localhost:5173',
  LOG_LEVEL: 'silent',
});
const key = mediaStreamKey(config);
const user: UserProfile = {
  id: randomUUID(),
  email: 'ana@example.test',
  name: 'Ana',
  role: 'USER',
  createdAt: new Date(0).toISOString(),
};
const sessionId = randomUUID();
const mediaId = randomUUID();
const video = randomBytes(64);

describe('tokens de enlaces firmados', () => {
  const target = `/media/${mediaId}/derivatives/video/stream`;
  const identity = { u: user.id, s: sessionId, c: 'android' as const };

  it('acepta el token ligado a su recurso hasta que caduca', () => {
    const now = Date.now();
    const { token, expiresAt } = signStreamToken(key, target, identity, now);
    expect(expiresAt.getTime() - now).toBeLessThanOrEqual(600_000);
    expect(verifyStreamToken(key, target, token, now)).toMatchObject(identity);
    expect(
      verifyStreamToken(key, target, token, expiresAt.getTime()),
    ).toBeNull();
  });

  it('rechaza tokens alterados, de otro recurso o de otra clave', () => {
    const { token } = signStreamToken(key, target, identity);
    const [body, mac] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...identity, u: randomUUID(), e: 9_999_999_999 }),
    ).toString('base64url');
    expect(verifyStreamToken(key, target, `${forged}.${mac}`)).toBeNull();
    expect(
      verifyStreamToken(key, target, `${body}.${'A'.repeat(43)}`),
    ).toBeNull();
    expect(verifyStreamToken(key, target, `${body}.`)).toBeNull();
    expect(
      verifyStreamToken(key, target.replace(mediaId, randomUUID()), token),
    ).toBeNull();
    expect(verifyStreamToken(key, `/family${target}`, token)).toBeNull();
    expect(
      verifyStreamToken(
        key,
        `/family/my-removals/${mediaId}/preview/video/stream`,
        token,
      ),
    ).toBeNull();
    expect(
      verifyStreamToken(
        mediaStreamKey({ JWT_SECRET: randomBytes(32).toString('base64url') }),
        target,
        token,
      ),
    ).toBeNull();
  });
});

describe('reproducción con enlace firmado', () => {
  let workspace: string;
  let storage: StorageSettings;
  let sessionActive: boolean;
  let owned: boolean;

  function app() {
    const db = {
      async query(_sql: string, parameters: unknown[]) {
        return owned && parameters[0] === user.id && parameters[1] === mediaId
          ? [{ id: mediaId, processing_status: 'ready', metadata: {} }]
          : [];
      },
    } as unknown as DataSource;
    const auth = {
      async authenticate(token: string) {
        if (token !== 'valid' || !sessionActive) throw unauthorized();
        return { user, sessionId };
      },
      async resumeSession(id: string, session: string, channel: string) {
        if (
          !sessionActive ||
          id !== user.id ||
          session !== sessionId ||
          channel !== 'android'
        )
          throw unauthorized();
        return { user, sessionId };
      },
    } as unknown as AuthService;
    const server = express();
    server.use(cookieParser());
    server.use(`${prefix}/media`, mediaRoutes(db, auth, config, storage));
    server.use(errorHandler(pino({ level: 'silent' })));
    return server;
  }

  async function link(server: express.Express) {
    const response = await request(server)
      .get(`${prefix}/media/${mediaId}/derivatives/video/link`)
      .set('Authorization', 'Bearer valid')
      .expect(200);
    const parsed = mediaStreamLinkSchema.parse(response.body);
    expect(Date.parse(parsed.expiresAt)).toBeGreaterThan(Date.now());
    return prefix + parsed.path;
  }

  beforeEach(async () => {
    sessionActive = true;
    owned = true;
    workspace = await fs.mkdtemp(
      join(await fs.realpath(tmpdir()), 'photos-stream-links-'),
    );
    const root = join(workspace, 'volume');
    await fs.mkdir(root);
    storage = { root, volumeId: randomUUID(), maxBytes: 32 * 1024 * 1024 };
    await initializeVolume(storage);
    const folder = join(root, 'derivatives', user.id, mediaId);
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(join(folder, 'video.mp4'), video);
  });

  afterEach(async () => {
    await fs.rm(workspace, { recursive: true, force: true });
  });

  it('entrega el vídeo completo, por rangos y con HEAD', async () => {
    const server = app();
    const url = await link(server);
    const full = await request(server)
      .get(url)
      .responseType('blob')
      .expect(200);
    expect(full.headers['content-type']).toBe('video/mp4');
    expect(full.headers['accept-ranges']).toBe('bytes');
    expect(full.headers['cache-control']).toBe('private, no-store');
    expect(full.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(Buffer.from(full.body)).toEqual(video);
    const partial = await request(server)
      .get(url)
      .set('Range', 'bytes=2-9')
      .responseType('blob')
      .expect(206);
    expect(partial.headers['content-range']).toBe(`bytes 2-9/${video.length}`);
    expect(Buffer.from(partial.body)).toEqual(video.subarray(2, 10));
    const invalid = await request(server)
      .get(url)
      .set('Range', 'bytes=999-')
      .expect(416);
    expect(invalid.headers['content-range']).toBe(`bytes */${video.length}`);
    await request(server)
      .head(url)
      .expect(200)
      .expect('Content-Length', String(video.length));
  });

  it('deniega enlaces sin autorización, caducados o de otro recurso', async () => {
    const server = app();
    await request(server)
      .get(`${prefix}/media/${mediaId}/derivatives/video/link`)
      .expect(401);
    await request(server)
      .get(`${prefix}/media/${mediaId}/derivatives/video/stream`)
      .expect(400);
    const url = await link(server);
    await request(server).get(url.replace(mediaId, randomUUID())).expect(401);
    const expired = signStreamToken(
      key,
      `/media/${mediaId}/derivatives/video/stream`,
      { u: user.id, s: sessionId, c: 'android' },
      Date.now() - 601_000,
    ).token;
    await request(server)
      .get(`${prefix}/media/${mediaId}/derivatives/video/stream`)
      .query({ token: expired })
      .expect(401);

    owned = false;
    await request(server).get(url).expect(404);
    await request(server)
      .get(`${prefix}/media/${mediaId}/derivatives/video/link`)
      .set('Authorization', 'Bearer valid')
      .expect(404);
    owned = true;
    sessionActive = false;
    await request(server).get(url).expect(401);
  });
});

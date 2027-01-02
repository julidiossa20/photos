import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../src/config/env.js';
import { refreshTokens, sessions } from '../src/modules/auth/entities.js';
import { authService } from '../src/modules/auth/service.js';

type Token = { hash: string; sessionId: string; consumedAt: Date | null };

function fakeDatabase() {
  const session = {
    id: randomUUID(),
    userId: randomUUID(),
    channel: 'android',
    revokedAt: null as Date | null,
    expiresAt: new Date(Date.now() + 86_400_000),
  };
  const tokens = new Map<string, Token>();
  const manager = {
    async findOneBy(entity: unknown, where: { hash?: string; id?: string }) {
      if (entity === refreshTokens) return tokens.get(where.hash ?? '') ?? null;
      return { id: where.id };
    },
    async findOne() {
      return session;
    },
    async insert(_entity: unknown, row: Omit<Token, 'consumedAt'>) {
      tokens.set(row.hash, { ...row, consumedAt: null });
    },
    async update(entity: unknown, key: string, patch: object) {
      if (entity === sessions) Object.assign(session, patch);
      else Object.assign(tokens.get(key) ?? {}, patch);
    },
  };
  const db = {
    transaction: (work: (value: typeof manager) => unknown) => work(manager),
  } as unknown as DataSource;
  const issue = () => {
    const token = randomBytes(32).toString('base64url');
    const hash = createHash('sha256').update(token).digest('hex');
    tokens.set(hash, { hash, sessionId: session.id, consumedAt: null });
    return token;
  };
  return { db, session, issue };
}

const config = {
  JWT_SECRET: randomBytes(32).toString('base64url'),
  JWT_ISSUER: 'photos-test',
  JWT_AUDIENCE: 'photos-test',
  ACCESS_TTL_SECONDS: 300,
} as Config;

afterEach(() => {
  vi.useRealTimers();
});

describe('rotación de refresco en Android', () => {
  it('acepta de nuevo un token recién rotado y revoca la sesión tras la gracia', async () => {
    vi.useFakeTimers();
    const { db, session, issue } = fakeDatabase();
    const service = authService(db, config);
    const token = issue();
    const first = await service.refresh(token, 'android');
    const second = await service.refresh(token, 'android');
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(session.revokedAt).toBeNull();

    vi.advanceTimersByTime(31_000);
    await expect(service.refresh(token, 'android')).rejects.toMatchObject({
      status: 401,
    });
    expect(session.revokedAt).toBeInstanceOf(Date);
  });

  it('mantiene la detección inmediata de reutilización en la web', async () => {
    const { db, session, issue } = fakeDatabase();
    session.channel = 'web';
    const service = authService(db, config);
    const token = issue();
    await service.refresh(token, 'web');
    await expect(service.refresh(token, 'web')).rejects.toMatchObject({
      status: 401,
    });
    expect(session.revokedAt).toBeInstanceOf(Date);
  });
});

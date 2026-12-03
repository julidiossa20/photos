import { createHash, randomBytes, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { IsNull, MoreThan } from 'typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';
import type { Login, Registration } from '@photos/shared';
import type { Config } from '../../config/env.js';
import { unauthorized } from '../../common/errors.js';
import { profile, users } from '../users/entities.js';
import { insertUserIfAbsent } from '../users/repository.js';
import { refreshTokens, sessions } from './entities.js';
import { hashPassword } from './password.js';

export type Channel = 'web' | 'android';
const claims = z.object({
  sub: z.uuid(),
  sid: z.uuid(),
  channel: z.enum(['web', 'android']),
  exp: z.number(),
});

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
async function issueRefresh(manager: EntityManager, sessionId: string) {
  const token = randomBytes(32).toString('base64url');
  await manager.insert(refreshTokens, { hash: digest(token), sessionId });
  return token;
}

export function authService(db: DataSource, config: Config) {
  const jwtKey = Buffer.from(config.JWT_SECRET, 'base64url');
  let dummyHash: Promise<string> | undefined;
  function accessToken(
    userId: string,
    sessionId: string,
    channel: Channel,
    expiresAt: Date,
  ) {
    return jwt.sign({ sid: sessionId, channel }, jwtKey, {
      algorithm: 'HS256',
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
      subject: userId,
      expiresIn: Math.min(
        config.ACCESS_TTL_SECONDS,
        Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
      ),
    });
  }
  return {
    async register({ name, email, password }: Registration) {
      const passwordHash = await hashPassword(password);
      await insertUserIfAbsent(db, { name, email, passwordHash });
    },
    async login({ email, password }: Login, channel: Channel) {
      const user = await db
        .getRepository(users)
        .createQueryBuilder('account')
        .addSelect('account.passwordHash')
        .where('account.email = :email', { email })
        .getOne();
      dummyHash ??= hashPassword(randomBytes(32).toString('base64url'));
      const fallback = await dummyHash;
      const valid = await argon2.verify(
        user?.passwordHash ?? fallback,
        password,
      );
      if (!user || !valid) throw unauthorized();
      return db.transaction(async (manager) => {
        const id = randomUUID();
        const expiresAt = new Date(
          Date.now() + config.REFRESH_TTL_SECONDS * 1000,
        );
        await manager.insert(sessions, {
          id,
          userId: user.id,
          channel,
          expiresAt,
        });
        const refreshToken = await issueRefresh(manager, id);
        return {
          accessToken: accessToken(user.id, id, channel, expiresAt),
          refreshToken,
          expiresAt,
        };
      });
    },
    async refresh(token: string, channel: Channel) {
      const hash = digest(token);
      const result = await db.transaction(async (manager) => {
        const known = await manager.findOneBy(refreshTokens, { hash });
        if (!known) return null;
        const session = await manager.findOne(sessions, {
          where: { id: known.sessionId, channel },
          lock: { mode: 'pessimistic_write' },
        });
        if (!session || session.revokedAt || session.expiresAt <= new Date())
          return null;

        const current = await manager.findOneBy(refreshTokens, { hash });
        if (!current) return null;
        if (current.consumedAt) {
          await manager.update(sessions, session.id, { revokedAt: new Date() });
          return null;
        }
        await manager.update(refreshTokens, hash, { consumedAt: new Date() });
        const refreshToken = await issueRefresh(manager, session.id);
        return {
          accessToken: accessToken(
            session.userId,
            session.id,
            channel,
            session.expiresAt,
          ),
          refreshToken,
          expiresAt: session.expiresAt,
        };
      });
      if (!result) throw unauthorized();
      return result;
    },
    async logout(token: string, channel: Channel) {
      const known = await db
        .getRepository(refreshTokens)
        .findOneBy({ hash: digest(token) });
      if (known)
        await db
          .getRepository(sessions)
          .update(
            { id: known.sessionId, channel, revokedAt: IsNull() },
            { revokedAt: new Date() },
          );
    },
    async authenticate(token: string, channel: Channel) {
      let identity: z.infer<typeof claims>;
      try {
        identity = claims.parse(
          jwt.verify(token, jwtKey, {
            algorithms: ['HS256'],
            issuer: config.JWT_ISSUER,
            audience: config.JWT_AUDIENCE,
          }),
        );
        if (identity.channel !== channel) throw unauthorized();
      } catch {
        throw unauthorized();
      }
      const session = await db.getRepository(sessions).findOneBy({
        id: identity.sid,
        userId: identity.sub,
        channel,
        revokedAt: IsNull(),
        expiresAt: MoreThan(new Date()),
      });
      if (!session) throw unauthorized();
      const user = await db
        .getRepository(users)
        .findOneBy({ id: session.userId });
      if (!user) throw unauthorized();
      return profile(user);
    },
  };
}

export type AuthService = ReturnType<typeof authService>;

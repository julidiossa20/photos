import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import type { Config } from '@photos/server-core/env';
import { HttpError, unauthorized } from '@photos/server-core/errors';
import type { Login, Registration } from '@photos/shared';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import type { DataSource, EntityManager } from 'typeorm';
import { IsNull, MoreThan } from 'typeorm';
import { z } from 'zod';
import { profile, users } from '../users/entities.js';
import { insertUserIfAbsent } from '../users/repository.js';
import { revokeSession } from './account-management.js';
import { bootstrapAdmin, readAdminPassword } from './bootstrap-admin.js';
import { refreshTokens, sessions } from './entities.js';
import { beginLogin } from './login-throttle.js';
import { hashPassword } from './password.js';

export type Channel = 'web' | 'android';
/** Window in which a consumed Android refresh token is still accepted. */
export const refreshReuseGraceMs = 30_000;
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
  async function activeSession(
    userId: string,
    sessionId: string,
    channel: Channel,
  ) {
    const session = await db.getRepository(sessions).findOneBy({
      id: sessionId,
      userId,
      channel,
      revokedAt: IsNull(),
      expiresAt: MoreThan(new Date()),
    });
    if (!session) throw unauthorized();
    const user = await db
      .getRepository(users)
      .findOneBy({ id: session.userId });
    if (user?.state !== 'active') throw unauthorized();
    return { user: profile(user), sessionId: session.id };
  }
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
      if (email === config.PHOTOS_ADMIN_EMAIL) {
        const {
          PHOTOS_ADMIN_PASSWORD_FILE: file,
          PHOTOS_ADMIN_PASSWORD: configured,
        } = config;
        if (file || configured) {
          const applied = await bootstrapAdmin(
            db,
            email,
            async () => {
              const expected = file
                ? await readAdminPassword(file)
                : (configured ?? '');
              if (
                !timingSafeEqual(
                  Buffer.from(digest(expected), 'hex'),
                  Buffer.from(digest(password), 'hex'),
                )
              )
                throw new HttpError(
                  403,
                  'ADMIN_CREDENTIALS_INVALID',
                  'La contraseña no coincide con la configurada para el administrador.',
                );
              return password;
            },
            { name, allowPasswordChange: true },
          );
          if (!applied)
            throw new HttpError(
              409,
              'ADMIN_ALREADY_CONFIGURED',
              'Ya existe una cuenta administradora en esta instalación.',
            );
          return;
        }
        throw new HttpError(
          403,
          'ADMIN_SETUP_REQUIRED',
          'Configura la contraseña del administrador en el archivo de entorno para usar Crear cuenta.',
        );
      }
      const [registration]: { enabled: boolean }[] = await db.query(
        'SELECT enabled FROM family_registration WHERE singleton',
      );
      if (!registration?.enabled)
        throw new HttpError(
          403,
          'REGISTRATION_CLOSED',
          'Registro cerrado. Contacte con el administrador.',
        );
      const passwordHash = await hashPassword(password);
      await insertUserIfAbsent(db, {
        name,
        email,
        passwordHash,
        state: 'pending',
      });
    },
    async login({ email, password }: Login, channel: Channel) {
      const identity = createHmac('sha256', jwtKey).update(email).digest('hex');
      const finish = await beginLogin(db, identity);
      let outcome: 'valid' | 'invalid' | undefined;
      try {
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
        if (!user || !valid) {
          outcome = 'invalid';
          throw unauthorized();
        }
        outcome = 'valid';
        return await db.transaction(async (manager) => {
          const [current]: { password_hash: string; state: string }[] =
            await manager.query(
              'SELECT password_hash, state FROM users WHERE id = $1 FOR UPDATE',
              [user.id],
            );
          if (current?.password_hash !== user.passwordHash)
            throw unauthorized();
          if (current.state !== 'active')
            throw new HttpError(
              403,
              'ACCOUNT_INACTIVE',
              'Tu cuenta necesita aprobación o reactivación.',
            );
          await manager.query(
            'UPDATE users SET last_access = now() WHERE id = $1',
            [user.id],
          );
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
      } finally {
        await finish(outcome);
      }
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
        const account = await manager.findOneBy(users, {
          id: session.userId,
          state: 'active',
        });
        if (!account) return null;

        const current = await manager.findOneBy(refreshTokens, { hash });
        if (!current) return null;
        if (
          current.consumedAt &&
          (channel !== 'android' ||
            Date.now() - current.consumedAt.getTime() > refreshReuseGraceMs)
        ) {
          await manager.update(sessions, session.id, { revokedAt: new Date() });
          return null;
        }
        // Android refreshes from the WebView and from background uploads at
        // the same time; a just-rotated token is accepted once more briefly.
        if (!current.consumedAt)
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
      return activeSession(identity.sub, identity.sid, channel);
    },
    /** Revalidates a session without an access token (signed media links). */
    resumeSession(userId: string, sessionId: string, channel: Channel) {
      return activeSession(userId, sessionId, channel);
    },
    listSessions(userId: string, current: string) {
      return db.query(
        `SELECT id, channel, expires_at AS "expiresAt", id = $2 AS current
         FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
         ORDER BY (id = $2) DESC, expires_at DESC, id LIMIT 100`,
        [userId, current],
      );
    },
    revokeSession(user: string, session: string, current: string) {
      return revokeSession(db, user, session, current);
    },
  };
}

export type AuthService = ReturnType<typeof authService>;

import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { hashPassword } from './password.js';

async function findAccount(manager: EntityManager, account: string) {
  const identity = account.trim().toLowerCase();
  const uuid = z.uuid().safeParse(identity);
  const [user]: { id: string }[] = uuid.success
    ? await manager.query('SELECT id FROM users WHERE id = $1', [uuid.data])
    : await manager.query('SELECT id FROM users WHERE email = $1', [
        z.email().max(254).parse(identity),
      ]);
  if (!user) throw new Error('La cuenta no existe.');
  return user.id;
}

async function revokeAccountSessions(manager: EntityManager, user: string) {
  await manager.query(
    'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
    [user],
  );
}

export async function resetPassword(
  db: DataSource,
  account: string,
  password: string,
) {
  const hash = await hashPassword(z.string().min(12).max(128).parse(password));
  await db.transaction(async (manager) => {
    const user = await findAccount(manager, account);
    const updated: unknown[] = await manager.query(
      'WITH changed AS (UPDATE users SET password_hash = $2 WHERE id = $1 RETURNING id) SELECT id FROM changed',
      [user, hash],
    );
    if (!updated.length) throw new Error('La cuenta no existe.');
    await revokeAccountSessions(manager, user);
    await manager.query(
      "INSERT INTO account_audit (user_id, action) VALUES ($1, 'password_reset')",
      [user],
    );
  });
}

export async function grantAdmin(db: DataSource, account: string) {
  return db.transaction(async (manager) => {
    const user = await findAccount(manager, account);
    const updated: unknown[] = await manager.query(
      `WITH changed AS (
        UPDATE users SET role = 'ADMIN', updated_at = now()
        WHERE id = $1 AND role <> 'ADMIN' RETURNING id
      ) SELECT id FROM changed`,
      [user],
    );
    if (!updated.length) return false;
    await revokeAccountSessions(manager, user);
    await manager.query(
      "INSERT INTO account_audit (user_id, action) VALUES ($1, 'admin_granted')",
      [user],
    );
    return true;
  });
}

export async function revokeSession(
  db: DataSource,
  user: string,
  session: string,
  current: string,
) {
  if (session === current)
    throw new HttpError(
      409,
      'CURRENT_SESSION',
      'Usa Cerrar sesión para salir de este dispositivo.',
    );
  await db.query(
    `WITH revoked AS (
      UPDATE sessions SET revoked_at = now()
      WHERE user_id = $1 AND id = $2 AND revoked_at IS NULL AND expires_at > now()
      RETURNING user_id
    ) INSERT INTO account_audit (user_id, action) SELECT user_id, 'session_revoked' FROM revoked`,
    [user, session],
  );
}

import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { hashPassword } from './password.js';

export async function resetPassword(
  db: DataSource,
  account: string,
  password: string,
) {
  const user = z.uuid().parse(account);
  const hash = await hashPassword(z.string().min(12).max(128).parse(password));
  await db.transaction(async (manager) => {
    const updated: unknown[] = await manager.query(
      'WITH changed AS (UPDATE users SET password_hash = $2 WHERE id = $1 RETURNING id) SELECT id FROM changed',
      [user, hash],
    );
    if (!updated.length) throw new Error('La cuenta no existe.');
    await manager.query(
      'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [user],
    );
    await manager.query(
      "INSERT INTO account_audit (user_id, action) VALUES ($1, 'password_reset')",
      [user],
    );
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

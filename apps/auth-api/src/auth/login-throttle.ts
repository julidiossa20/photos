import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { HttpError } from '@photos/server-core/errors';

export function failedLoginDelay(failures: number) {
  return failures < 3 ? 0 : Math.min(300, 2 ** (failures - 3));
}

export async function beginLogin(db: DataSource, identity: string) {
  const token = randomUUID();
  const failures = await db.transaction(async (manager) => {
    // The global row serializes admission only. Argon2 runs outside the transaction.
    const [budget]: { available: boolean }[] = await manager.query(
      `SELECT attempts < 120 OR window_start <= now() - interval '1 minute' AS available
        FROM login_attempt_budget WHERE singleton FOR UPDATE`,
    );
    if (!budget?.available) return null;
    await manager.query('DELETE FROM login_attempts WHERE expires_at <= now()');
    const [count]: { total: number; in_flight: number }[] = await manager.query(
      `SELECT count(*)::integer AS total,
        count(*) FILTER (WHERE lease_until > now())::integer AS in_flight FROM login_attempts`,
    );
    if (!count || count.total >= 10000 || count.in_flight >= 8) return null;
    const [entry]: { failures: number }[] = await manager.query(
      `WITH reserved AS (
        INSERT INTO login_attempts (identity, expires_at, lease_token, lease_until)
        VALUES ($1, now() + interval '15 minutes', $2, now() + interval '90 seconds')
        ON CONFLICT (identity) DO UPDATE SET lease_token = $2, lease_until = now() + interval '90 seconds',
          expires_at = GREATEST(login_attempts.expires_at, now() + interval '90 seconds')
        WHERE login_attempts.allowed_at <= now()
          AND COALESCE(login_attempts.lease_until, '-infinity') <= now()
        RETURNING failures
      ) SELECT failures FROM reserved`,
      [identity, token],
    );
    if (!entry) return null;
    await manager.query(`UPDATE login_attempt_budget SET
      attempts = CASE WHEN window_start <= now() - interval '1 minute' THEN 1 ELSE attempts + 1 END,
      window_start = CASE WHEN window_start <= now() - interval '1 minute' THEN now() ELSE window_start END
      WHERE singleton`);
    return entry.failures;
  });
  if (failures === null)
    throw new HttpError(
      429,
      'RATE_LIMITED',
      'Espera antes de volver a intentarlo.',
    );

  return async (outcome: 'valid' | 'invalid' | undefined) => {
    if (outcome === 'valid') {
      await db.query(
        'DELETE FROM login_attempts WHERE identity = $1 AND lease_token = $2',
        [identity, token],
      );
    } else if (outcome === 'invalid') {
      await db.query(
        `UPDATE login_attempts SET failures = LEAST(failures + 1, 16),
          allowed_at = now() + $3 * interval '1 second', expires_at = now() + interval '15 minutes',
          lease_token = NULL, lease_until = NULL WHERE identity = $1 AND lease_token = $2`,
        [identity, token, failedLoginDelay(failures + 1)],
      );
    } else {
      await db.query(
        'UPDATE login_attempts SET lease_token = NULL, lease_until = NULL WHERE identity = $1 AND lease_token = $2',
        [identity, token],
      );
    }
  };
}

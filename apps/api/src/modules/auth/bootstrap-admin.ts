import { randomUUID } from 'node:crypto';
import { open } from 'node:fs/promises';
import { administratorPasswordSchema } from '@photos/shared';
import argon2 from 'argon2';
import type { DataSource, EntityManager } from 'typeorm';
import { hashPassword } from './password.js';

async function recordAdminChange(
  manager: EntityManager,
  userId: string,
  action: 'admin_granted' | 'password_reset',
) {
  await manager.query(
    'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
    [userId],
  );
  await manager.query(
    'INSERT INTO account_audit (user_id, action) VALUES ($1, $2)',
    [userId, action],
  );
}

export async function bootstrapAdmin(
  db: DataSource,
  email: string,
  password: () => Promise<string>,
  { name = 'Administrador', allowPasswordChange = false } = {},
) {
  return db.transaction(async (manager) => {
    await manager.query(
      "SELECT pg_advisory_xact_lock(hashtext('photos:admin-bootstrap'))",
    );
    const [admin]: { id: string; email: string; password_hash: string }[] =
      await manager.query(
        "SELECT id, email, password_hash FROM users WHERE role = 'ADMIN' FOR UPDATE",
      );
    if (admin) {
      if (!allowPasswordChange || admin.email !== email) return false;
      const validated = administratorPasswordSchema.parse(await password());
      if (await argon2.verify(admin.password_hash, validated)) return true;
      await manager.query(
        'UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1',
        [admin.id, await hashPassword(validated)],
      );
      await recordAdminChange(manager, admin.id, 'password_reset');
      return true;
    }

    const initialized: unknown[] = await manager.query(
      'SELECT 1 FROM account_bootstrap',
    );
    if (initialized.length) return false;
    const hash = await hashPassword(
      administratorPasswordSchema.parse(await password()),
    );
    const [account]: { id: string }[] = await manager.query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $4, $2, $3, 'ADMIN')
       ON CONFLICT (email) DO UPDATE SET password_hash = $3, role = 'ADMIN',
         state = 'active', password_temporary = false, updated_at = now()
       RETURNING id`,
      [randomUUID(), email, hash, name],
    );
    if (!account) throw new Error('No se pudo inicializar la cuenta.');
    await manager.query(
      'INSERT INTO account_bootstrap (singleton, user_id) VALUES (true, $1)',
      [account.id],
    );
    await recordAdminChange(manager, account.id, 'admin_granted');
    return true;
  });
}

export async function readAdminPassword(path: string) {
  const file = await open(path, 'r');
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > 514)
      throw new Error('Archivo de contraseña inicial inválido.');
    const bytes = Buffer.alloc(515);
    const { bytesRead } = await file.read(bytes);
    if (bytesRead > 514)
      throw new Error('Archivo de contraseña inicial inválido.');
    return bytes
      .subarray(0, bytesRead)
      .toString('utf8')
      .replace(/\r?\n$/, '');
  } finally {
    await file.close();
  }
}

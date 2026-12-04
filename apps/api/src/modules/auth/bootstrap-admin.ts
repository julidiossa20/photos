import { randomUUID } from 'node:crypto';
import { open } from 'node:fs/promises';
import { accountPasswordSchema } from '@photos/shared';
import type { DataSource } from 'typeorm';
import { hashPassword } from './password.js';

export async function bootstrapAdmin(
  db: DataSource,
  email: string,
  password: () => Promise<string>,
  name = 'Administrador',
) {
  return db.transaction(async (manager) => {
    await manager.query(
      "SELECT pg_advisory_xact_lock(hashtext('photos:admin-bootstrap'))",
    );
    const initialized: unknown[] = await manager.query(
      "SELECT 1 FROM account_bootstrap UNION ALL SELECT 1 FROM users WHERE role = 'ADMIN'",
    );
    if (initialized.length) return false;
    const hash = await hashPassword(
      accountPasswordSchema.parse(await password()),
    );
    const [account]: { id: string }[] = await manager.query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $4, $2, $3, 'ADMIN')
       ON CONFLICT (email) DO UPDATE SET password_hash = $3, role = 'ADMIN', updated_at = now()
       RETURNING id`,
      [randomUUID(), email, hash, name],
    );
    if (!account) throw new Error('No se pudo inicializar la cuenta.');
    await manager.query(
      'INSERT INTO account_bootstrap (singleton, user_id) VALUES (true, $1)',
      [account.id],
    );
    await manager.query(
      'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [account.id],
    );
    await manager.query(
      "INSERT INTO account_audit (user_id, action) VALUES ($1, 'admin_granted')",
      [account.id],
    );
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

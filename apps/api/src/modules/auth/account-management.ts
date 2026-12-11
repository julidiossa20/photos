import {
  accountPasswordSchema,
  administratorPasswordSchema,
} from '@photos/shared';
import argon2 from 'argon2';
import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { parseInput } from '../../middlewares/validation.js';
import { lockFamily } from '../family/scope.js';
import { hashPassword } from './password.js';

async function lockFamilyRecovery(manager: EntityManager) {
  const [family] = await manager.query(
    'SELECT id FROM libraries WHERE personal_owner IS NULL',
  );
  if (family) await lockFamily(manager, family.id);
}

export async function isFamilyAdministrator(
  manager: EntityManager,
  target: string,
) {
  const [administrator] = await manager.query(
    "SELECT 1 FROM family_members WHERE user_id = $1 AND accepted AND role = 'administrator'",
    [target],
  );
  return Boolean(administrator);
}

async function keepFamilyAdministrator(manager: EntityManager, target: string) {
  if (await isFamilyAdministrator(manager, target))
    throw new HttpError(
      403,
      'FAMILY_ACCESS_DENIED',
      'Usa Cuentas familiares para recuperar esta cuenta.',
    );
}

async function findAccount(manager: EntityManager, account: string) {
  const identity = account.trim().toLowerCase();
  const uuid = z.uuid().safeParse(identity);
  const [user]: { id: string; role: string }[] = uuid.success
    ? await manager.query(
        'SELECT id, role FROM users WHERE id = $1 FOR UPDATE',
        [uuid.data],
      )
    : await manager.query(
        'SELECT id, role FROM users WHERE email = $1 FOR UPDATE',
        [z.email().max(254).parse(identity)],
      );
  if (!user) throw new Error('La cuenta no existe.');
  return user;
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
  const hash = await hashPassword(accountPasswordSchema.parse(password));
  await db.transaction(async (manager) => {
    await lockFamilyRecovery(manager);
    const user = await findAccount(manager, account);
    if (user.role === 'ADMIN')
      throw new HttpError(
        403,
        'ADMIN_PASSWORD_MANAGED',
        'Cambia la contraseña del administrador en el entorno y confírmala en Crear cuenta.',
      );
    await keepFamilyAdministrator(manager, user.id);
    const updated: unknown[] = await manager.query(
      'WITH changed AS (UPDATE users SET password_hash = $2, password_temporary = true WHERE id = $1 RETURNING id) SELECT id FROM changed',
      [user.id, hash],
    );
    if (!updated.length) throw new Error('La cuenta no existe.');
    await revokeAccountSessions(manager, user.id);
    await manager.query(
      "INSERT INTO account_audit (user_id, action) VALUES ($1, 'password_reset')",
      [user.id],
    );
  });
}

export async function changeAccountPassword(
  db: DataSource,
  actor: string,
  target: string,
  currentPassword: string,
  password: string,
) {
  const self = actor === target;
  await db.transaction(async (manager) => {
    await lockFamilyRecovery(manager);
    const [account]: { password_hash: string; role: string }[] =
      await manager.query(
        'SELECT password_hash, role FROM users WHERE id = $1 FOR UPDATE',
        [actor],
      );
    if (
      !account ||
      !(await argon2.verify(account.password_hash, currentPassword))
    )
      throw new HttpError(
        403,
        'PASSWORD_CONFIRMATION_FAILED',
        'La contraseña actual no coincide.',
      );
    if (!self && account.role !== 'ADMIN')
      throw new HttpError(403, 'FORBIDDEN', 'Acceso denegado.');
    if (!self) await keepFamilyAdministrator(manager, target);
    const policy =
      self &&
      (account.role === 'ADMIN' ||
        (await isFamilyAdministrator(manager, target)))
        ? administratorPasswordSchema
        : accountPasswordSchema;
    if (
      !policy.safeParse(password).success &&
      policy === administratorPasswordSchema
    )
      throw new HttpError(
        400,
        'ADMIN_PASSWORD_LENGTH',
        'Usa al menos 12 caracteres para la contraseña de administrador.',
      );
    const updated: unknown[] = await manager.query(
      `WITH changed AS (
        UPDATE users SET password_hash = $2, password_temporary = NOT $3::boolean, updated_at = now()
        WHERE id = $1 AND ($3::boolean OR role = 'USER') RETURNING id
      ) SELECT id FROM changed`,
      [target, await hashPassword(parseInput(policy, password)), self],
    );
    if (!updated.length)
      throw new HttpError(
        404,
        'ACCOUNT_NOT_MANAGED',
        'Esta cuenta no se puede recuperar desde el panel.',
      );
    await revokeAccountSessions(manager, target);
    await manager.query(
      "INSERT INTO account_audit (user_id, action, actor_id) VALUES ($1, 'password_reset', $2)",
      [target, actor],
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

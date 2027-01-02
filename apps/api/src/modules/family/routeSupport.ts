import { allowedApplications } from '@photos/auth';
import type { FamilyRole } from '@photos/shared';
import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { currentUser } from '../auth/session-middleware.js';
import { applicationAccessMode, effectiveContext } from './identity.js';
import { lockFamily } from './scope.js';

export const empty = z.strictObject({});
export const distinctResourceIds = z
  .array(z.uuid())
  .max(100)
  .transform((values) => [...new Set(values)]);
export const derivativeQuery = z.strictObject({
  video: z.literal('1').optional(),
  thumbnail: z.literal('1').optional(),
});
export function derivativeKind(query: z.infer<typeof derivativeQuery>) {
  return query.thumbnail ? 'thumbnail' : query.video ? 'video' : 'preview';
}

export const publishedReference = `
  AND EXISTS (
    WITH permitted AS MATERIALIZED (SELECT id FROM family_scope.authorized_folders())
    SELECT 1 FROM public.family_folder_media direct JOIN permitted ON permitted.id = direct.folder_id
    WHERE direct.owner_id = item.owner_id AND direct.media_id = item.id
    UNION ALL
    SELECT 1 FROM public.album_media link
    JOIN public.albums album ON (album.owner_id, album.id) = (link.owner_id, link.album_id)
      AND album.rules IS NULL JOIN permitted ON permitted.id = album.folder_id
    WHERE link.owner_id = item.owner_id AND link.media_id = item.id
  )`;

export async function ownPreviewContext(
  manager: EntityManager,
  owner: string,
  locals: Record<string, unknown>,
) {
  await lockFamily(manager, owner);
  const member = await effectiveContext(manager, locals);
  if (member.owner !== owner) throw unavailable();
  const actor = member.target ?? currentUser(locals).id;
  if (
    !(
      await allowedApplications(manager, actor, applicationAccessMode(member))
    ).includes('photos')
  )
    throw denied();
  await manager.query(
    "SELECT set_config('photos.family_owner', $1, true), set_config('photos.family_actor', $2, true)",
    [owner, actor],
  );
  return actor;
}
export const key = z.strictObject({ id: z.uuid() });
export const unavailable = () =>
  new HttpError(404, 'FAMILY_RESOURCE_NOT_FOUND', 'No se encontró el recurso.');
export const denied = () =>
  new HttpError(
    403,
    'FAMILY_ACCESS_DENIED',
    'Tu cuenta no tiene permiso para esta acción en la biblioteca familiar.',
  );
export async function familyOwner(db: Pick<DataSource, 'query'>) {
  const [library]: { id: string }[] = await db.query(
    'SELECT id FROM libraries WHERE personal_owner IS NULL',
  );
  if (!library) throw unavailable();
  return library.id;
}

export async function adminTransaction<T>(
  db: DataSource,
  locals: Record<string, unknown>,
  update: (manager: EntityManager, owner: string) => Promise<T>,
) {
  return db.transaction(async (manager) => {
    const owner = await familyOwner(manager);
    await lockFamily(manager, owner);
    const member = await effectiveContext(manager, locals);
    if (
      member.owner !== owner ||
      member.target ||
      member.role !== 'administrator' ||
      !member.admin
    )
      throw denied();
    return update(manager, owner);
  });
}

export async function stopImports(
  manager: EntityManager,
  owner: string,
  member: string,
) {
  await manager.query(
    'UPDATE users SET authorization_epoch = authorization_epoch + 1 WHERE id = $1',
    [member],
  );
  await manager.query(
    `UPDATE import_jobs SET cancel_requested = true,
        status = CASE WHEN status = 'running' THEN 'cancelled' ELSE status END,
        web_worker_pid = NULL, updated_at = now()
      WHERE owner_id = $1 AND imported_by = $2 AND status IN ('running', 'cancelled', 'failed')`,
    [owner, member],
  );
}

export async function removalReferences(
  manager: EntityManager,
  owner: string,
  photo: string,
) {
  type Reference = { id: string; name: string; folderId: string | null };
  const folders = await manager.query<Reference[]>(
    `SELECT folder.id,folder.name,folder.parent_id AS "folderId" FROM family_folder_media link
      JOIN album_folders folder ON folder.owner_id = link.owner_id AND folder.id = link.folder_id
      WHERE link.owner_id = $1 AND link.media_id = $2 ORDER BY folder.name,folder.id`,
    [owner, photo],
  );
  const albums = await manager.query<Reference[]>(
    `SELECT album.id,album.name,album.folder_id AS "folderId" FROM album_media link
      JOIN albums album ON album.owner_id = link.owner_id AND album.id = link.album_id
      WHERE link.owner_id = $1 AND link.media_id = $2 ORDER BY album.name,album.id`,
    [owner, photo],
  );
  return { folders, albums };
}

export async function audit(
  manager: EntityManager,
  owner: string,
  actor: string,
  target: string | null,
  action: string,
) {
  await manager.query(
    'INSERT INTO family_admin_history (library_id, actor_id, target_id, action) VALUES ($1,$2,$3,$4)',
    [owner, actor, target, action],
  );
}

export async function preserveAdministrator(
  manager: EntityManager,
  owner: string,
  id: string,
  next?: FamilyRole,
) {
  const [member]: {
    role: FamilyRole | null;
    accepted: boolean | null;
    principal: boolean;
  }[] = await manager.query(
    `SELECT member.role, member.accepted, account.role = 'ADMIN' AS principal FROM users account
       LEFT JOIN family_members member ON member.library_id = $1 AND member.user_id = account.id WHERE account.id = $2`,
    [owner, id],
  );
  if (!member) throw unavailable();
  if (next === 'administrator') return;
  if (member.principal)
    throw new HttpError(
      409,
      'FAMILY_PRINCIPAL_ADMIN',
      'La cuenta administradora principal está protegida.',
    );
  if (member.role !== 'administrator' || !member.accepted) return;
  const [another] = await manager.query(
    "SELECT 1 FROM family_members member JOIN users account ON account.id = user_id WHERE library_id = $1 AND user_id <> $2 AND member.role = 'administrator' AND accepted AND account.state = 'active' AND NOT account.password_temporary LIMIT 1",
    [owner, id],
  );
  if (!another)
    throw new HttpError(
      409,
      'FAMILY_LAST_ADMIN',
      'Conserva al menos un administrador activo.',
    );
}

export async function requireAdministratorPassword(
  manager: EntityManager,
  id: string,
) {
  await manager.query(
    'UPDATE users SET password_temporary = true, updated_at = now() WHERE id = $1',
    [id],
  );
  await manager.query(
    'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
    [id],
  );
}

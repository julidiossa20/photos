import type { EntityManager } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import { currentFamily, requireFamilyAdministrator } from './scope.js';

export const missingFamilyResource = () =>
  new HttpError(404, 'FAMILY_RESOURCE_NOT_FOUND', 'No se encontró el recurso.');

export async function requireRoot(
  manager: EntityManager,
  owner: string,
  id: string,
  application?: 'photos' | 'documents',
) {
  const [folder] = await manager.query(
    'SELECT id FROM public.album_folders WHERE owner_id = $1 AND id = $2 AND parent_id IS NULL AND ($3::text IS NULL OR application=$3)',
    [owner, id, application ?? null],
  );
  if (!folder) throw missingFamilyResource();
}

export async function setFolderPermission(
  manager: EntityManager,
  owner: string,
  member: string,
  folder: string,
  level: 'view' | 'organize' | null,
) {
  await requireRoot(manager, owner, folder);
  const [account] = await manager.query(
    `SELECT account.id FROM public.users account JOIN public.family_members membership ON membership.user_id = account.id
       WHERE account.id = $1 AND account.state = 'active' AND membership.library_id = $2 AND membership.accepted`,
    [member, owner],
  );
  if (!account) throw missingFamilyResource();
  if (level) {
    await manager.query(
      `INSERT INTO public.family_root_permissions (owner_id,folder_id,user_id,level) VALUES ($1,$2,$3,$4)
       ON CONFLICT (owner_id,folder_id,user_id) DO UPDATE SET level = excluded.level`,
      [owner, folder, member, level],
    );
  } else {
    await manager.query(
      'DELETE FROM public.family_root_permissions WHERE owner_id = $1 AND folder_id = $2 AND user_id = $3',
      [owner, folder, member],
    );
  }
  await manager.query(
    'UPDATE public.users SET authorization_epoch = authorization_epoch + 1 WHERE id = $1',
    [member],
  );
}

export async function requireOrganizeFolder(
  manager: EntityManager,
  folder?: string | null,
) {
  if (currentFamily()?.role !== 'reader') return;
  const [access] = await manager.query(
    "SELECT family_scope.root($1) AS root WHERE family_scope.folder_level($1) = 'organize'",
    [folder ?? null],
  );
  if (!access) requireFamilyAdministrator();
  return access?.root as string | undefined;
}

export async function requireOrganizeAlbum(
  manager: EntityManager,
  owner: string,
  album: string,
) {
  if (currentFamily()?.role !== 'reader') return;
  const [row] = await manager.query(
    'SELECT folder_id FROM public.albums WHERE owner_id = $1 AND id = $2 AND rules IS NULL',
    [owner, album],
  );
  return requireOrganizeFolder(manager, row?.folder_id);
}

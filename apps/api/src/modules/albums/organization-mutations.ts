import { randomUUID } from 'node:crypto';
import type {
  FolderInput,
  FolderUpdate,
  OrganizationMove,
} from '@photos/shared';
import type { DataSource, EntityManager } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import { recordOrganizationMove } from './organization-activity.js';
import {
  requireOrganizeAlbum,
  requireOrganizeFolder,
  setFolderPermission,
} from '../family/permissions.js';
import { currentFamily, requireFamilyAdministrator } from '../family/scope.js';
import { noAlbum } from './album-summary.js';
import { folderMissing, folderPaths } from './organization-query.js';

const maxDepth = 12;

export async function lockOrganization(manager: EntityManager, owner: string) {
  await manager.query(
    'SELECT pg_advisory_xact_lock(hashtextextended($1, 15031102))',
    [owner],
  );
}

export async function requireFolder(
  manager: EntityManager,
  owner: string,
  id?: string | null,
) {
  if (!id) return [];
  const path = (await folderPaths(manager, owner, [id])).get(id);
  if (!path) throw folderMissing();
  return path;
}

function checkDepth(depth: number) {
  if (depth > maxDepth)
    throw new HttpError(
      409,
      'FOLDER_DEPTH_LIMIT',
      `Puedes organizar hasta ${maxDepth} niveles de carpetas.`,
    );
}

export function organizationMutation<T>(
  db: DataSource,
  owner: string,
  apply: (manager: EntityManager) => Promise<T>,
) {
  return db
    .transaction(async (manager) => {
      await lockOrganization(manager, owner);
      return apply(manager);
    })
    .catch((failure: unknown) => {
      if (
        typeof failure === 'object' &&
        failure !== null &&
        'constraint' in failure &&
        failure.constraint === 'album_folders_name_idx'
      )
        throw new HttpError(
          409,
          'FOLDER_NAME_CONFLICT',
          'Ya existe una carpeta con ese nombre aquí.',
        );
      throw failure;
    });
}

export async function createFolder(
  db: DataSource,
  owner: string,
  input: FolderInput,
) {
  return organizationMutation(db, owner, async (manager) => {
    await requireOrganizeFolder(manager, input.folderId);
    if (input.permissions?.length) requireFamilyAdministrator();
    checkDepth(
      (await requireFolder(manager, owner, input.folderId)).length + 1,
    );
    const id = randomUUID();
    await manager.query(
      'INSERT INTO public.album_folders (id, owner_id, parent_id, name, description) VALUES ($1, $2, $3, $4, $5)',
      [
        id,
        owner,
        input.folderId ?? null,
        input.name,
        input.description ?? null,
      ],
    );
    for (const grant of input.permissions ?? [])
      await setFolderPermission(manager, owner, grant.id, id, grant.level);
    return id;
  });
}

export async function editFolder(
  db: DataSource,
  owner: string,
  id: string,
  input: FolderUpdate,
) {
  await organizationMutation(db, owner, async (manager) => {
    await requireOrganizeFolder(manager, id);
    if (currentFamily()?.role === 'reader') {
      const path = await requireFolder(manager, owner, id);
      if (path.length === 1) requireFamilyAdministrator();
    }
    const rows: unknown[] = await manager.query(
      `WITH updated AS (
        UPDATE album_folders SET name = COALESCE($3, name),
          description = CASE WHEN $4::boolean THEN $5 ELSE description END,
          updated_at = now() WHERE owner_id = $1 AND id = $2 RETURNING id
      ) SELECT id FROM updated`,
      [
        owner,
        id,
        input.name ?? null,
        input.description !== undefined,
        input.description ?? null,
      ],
    );
    if (!rows.length) throw folderMissing();
  });
}

async function moveItems(
  manager: EntityManager,
  owner: string,
  input: OrganizationMove,
) {
  const destination = await requireFolder(manager, owner, input.folderId);
  const folderIds = input.items
    .filter(({ kind }) => kind === 'folder')
    .map(({ id }) => id);
  const albumIds = input.items
    .filter(({ kind }) => kind === 'album')
    .map(({ id }) => id);
  if (currentFamily()?.role === 'reader') {
    const root = await requireOrganizeFolder(manager, input.folderId);
    for (const id of folderIds)
      if (id === root || (await requireOrganizeFolder(manager, id)) !== root)
        requireFamilyAdministrator();
    for (const id of albumIds)
      if ((await requireOrganizeAlbum(manager, owner, id)) !== root)
        requireFamilyAdministrator();
  }
  const selected = new Set(folderIds);
  if (destination.some(({ id }) => selected.has(id)))
    throw new HttpError(
      409,
      'FOLDER_CYCLE',
      'El destino está dentro de una carpeta seleccionada.',
    );

  await recordOrganizationMove(
    manager,
    owner,
    folderIds,
    albumIds,
    input.folderId,
  );
  if (folderIds.length) {
    const paths = await folderPaths(manager, owner, folderIds);
    if (paths.size !== folderIds.length) throw folderMissing();
    if (
      [...paths.values()].some((path) =>
        path.slice(0, -1).some(({ id }) => selected.has(id)),
      )
    )
      throw new HttpError(
        409,
        'NESTED_SELECTION',
        'Selecciona la carpeta superior o sus subcarpetas por separado.',
      );
    const [branch]: { depth: number }[] = await manager.query(
      `WITH RECURSIVE children AS (
        SELECT id, 1 AS depth FROM album_folders WHERE owner_id = $1 AND id = ANY($2::uuid[])
        UNION ALL
        SELECT folder.id, child.depth + 1 FROM children child
        JOIN album_folders folder ON folder.owner_id = $1 AND folder.parent_id = child.id
        WHERE child.depth < 13
      ) SELECT max(depth)::integer AS depth FROM children`,
      [owner, folderIds],
    );
    checkDepth(destination.length + (branch?.depth ?? 0));
    if (currentFamily()?.role === 'administrator' && input.folderId)
      await manager.query(
        'DELETE FROM public.family_root_permissions WHERE owner_id = $1 AND folder_id = ANY($2::uuid[])',
        [owner, folderIds],
      );
    await manager.query(
      'UPDATE album_folders SET parent_id = $3, updated_at = now() WHERE owner_id = $1 AND id = ANY($2::uuid[])',
      [owner, folderIds, input.folderId],
    );
  }
  if (albumIds.length) {
    const albums: { id: string; folder_id: string | null }[] =
      await manager.query(
        'SELECT id, folder_id FROM albums WHERE owner_id = $1 AND id = ANY($2::uuid[])',
        [owner, albumIds],
      );
    if (albums.length !== albumIds.length) throw noAlbum();
    if (folderIds.length) {
      const parents = [
        ...new Set(
          albums.flatMap(({ folder_id }) => (folder_id ? [folder_id] : [])),
        ),
      ];
      const paths = await folderPaths(manager, owner, parents);
      if (
        [...paths.values()].some((path) =>
          path.some(({ id }) => selected.has(id)),
        )
      )
        throw new HttpError(
          409,
          'NESTED_SELECTION',
          'Selecciona la carpeta superior o sus álbumes por separado.',
        );
    }
    await manager.query(
      'UPDATE albums SET folder_id = $3, updated_at = now() WHERE owner_id = $1 AND id = ANY($2::uuid[])',
      [owner, albumIds, input.folderId],
    );
  }
}

export async function moveOrganization(
  db: DataSource,
  owner: string,
  input: OrganizationMove,
) {
  await organizationMutation(db, owner, (manager) =>
    moveItems(manager, owner, input),
  );
}

export async function removeFolder(
  db: DataSource,
  owner: string,
  id: string,
  destination?: string | null,
) {
  await organizationMutation(db, owner, async (manager) => {
    await requireFolder(manager, owner, id);
    const items: OrganizationMove['items'] = await manager.query(
      `SELECT id, 'folder' AS kind FROM album_folders WHERE owner_id = $1 AND parent_id = $2
       UNION ALL SELECT id, 'album' FROM albums WHERE owner_id = $1 AND folder_id = $2`,
      [owner, id],
    );
    const [direct] = currentFamily()
      ? await manager.query(
          'SELECT EXISTS (SELECT 1 FROM public.family_folder_media WHERE owner_id = $1 AND folder_id = $2) AS present',
          [owner, id],
        )
      : [];
    if (items.length || direct?.present) {
      if (destination === undefined)
        throw new HttpError(
          409,
          'FOLDER_NOT_EMPTY',
          'Elige dónde mover el contenido antes de eliminar la carpeta.',
        );
      const path = await requireFolder(manager, owner, destination);
      if (path.some((part) => part.id === id))
        throw new HttpError(
          409,
          'FOLDER_CYCLE',
          'Elige un destino fuera de esta carpeta.',
        );
      if (items.length)
        await moveItems(manager, owner, { folderId: destination, items });
      if (direct?.present && destination)
        await manager.query(
          `INSERT INTO public.family_folder_media(owner_id,folder_id,media_id)
           SELECT owner_id,$3,media_id FROM public.family_folder_media WHERE owner_id = $1 AND folder_id = $2 ON CONFLICT DO NOTHING`,
          [owner, id, destination],
        );
    }
    await manager.query(
      'DELETE FROM album_folders WHERE owner_id = $1 AND id = $2',
      [owner, id],
    );
  });
}

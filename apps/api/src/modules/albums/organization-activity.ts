import type { EntityManager } from 'typeorm';
import { currentFamily } from '../family/scope.js';

export async function recordOrganizationMove(
  manager: EntityManager,
  owner: string,
  folders: string[],
  albums: string[],
  destination: string | null,
) {
  const actor = currentFamily()?.authenticated ?? owner;
  await manager.query(
    `WITH RECURSIVE moving_folders AS (
      SELECT id,parent_id,name FROM public.album_folders
      WHERE owner_id=$1 AND id=ANY($2::uuid[]) AND parent_id IS DISTINCT FROM $4::uuid
    ), tree(origin,id) AS (
      SELECT id,id FROM moving_folders
      UNION ALL SELECT tree.origin,child.id FROM tree JOIN public.album_folders child ON child.parent_id=tree.id
        WHERE child.owner_id=$1
    ), affected AS (
      SELECT link.media_id, 'folder' AS kind, folder.name, folder.parent_id AS previous, folder.id
      FROM tree JOIN moving_folders folder ON folder.id=tree.origin
        JOIN public.family_folder_media link ON link.owner_id=$1 AND link.folder_id=tree.id
      UNION
      SELECT link.media_id, 'folder', folder.name, folder.parent_id, folder.id
      FROM tree JOIN moving_folders folder ON folder.id=tree.origin
        JOIN public.albums album ON album.owner_id=$1 AND album.folder_id=tree.id
        JOIN public.album_media link ON link.owner_id=$1 AND link.album_id=album.id
      UNION
      SELECT link.media_id, 'album', album.name, album.folder_id, album.id
      FROM public.albums album JOIN public.album_media link ON link.owner_id=$1 AND link.album_id=album.id
      WHERE album.owner_id=$1 AND album.id=ANY($3::uuid[]) AND album.folder_id IS DISTINCT FROM $4::uuid
    ) INSERT INTO public.media_metadata_history (id,owner_id,media_id,actor_id,changes)
      SELECT gen_random_uuid(),$1,affected.media_id,$5,jsonb_build_object('organizationMoved',jsonb_build_object(
        'before',jsonb_agg(concat_ws(' / ',old_parent.name,affected.name) ORDER BY affected.kind,affected.id),
        'after',jsonb_agg(concat_ws(' / ',new_parent.name,affected.name) ORDER BY affected.kind,affected.id)))
      FROM affected
      LEFT JOIN public.album_folders old_parent ON old_parent.owner_id=$1 AND old_parent.id=affected.previous
      LEFT JOIN public.album_folders new_parent ON new_parent.owner_id=$1 AND new_parent.id=$4::uuid
      GROUP BY affected.media_id`,
    [owner, folders, albums, destination, actor],
  );
}

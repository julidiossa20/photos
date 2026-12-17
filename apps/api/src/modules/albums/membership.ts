import type { EntityManager } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import { requireOrganizeAlbum } from '../family/permissions.js';
import { currentFamily, requireFamilyAdministrator } from '../family/scope.js';
import { noAlbum, smartAlbumMembership } from './album-summary.js';

export async function addAlbumItems(
  manager: EntityManager,
  owner: string,
  albumIds: string[],
  mediaIds: string[],
) {
  const albums: { smart: boolean }[] = await manager.query(
    'SELECT rules IS NOT NULL AS smart FROM albums WHERE owner_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE',
    [owner, albumIds],
  );
  if (albums.length !== albumIds.length) throw noAlbum();
  if (albums.some(({ smart }) => smart)) throw smartAlbumMembership();
  const items: unknown[] = await manager.query(
    'SELECT id FROM media WHERE owner_id = $1 AND id = ANY($2::uuid[]) AND trashed_at IS NULL ORDER BY id FOR SHARE',
    [owner, mediaIds],
  );
  if (items.length !== mediaIds.length)
    throw new HttpError(
      404,
      'MEDIA_NOT_FOUND',
      'No se encontraron todos los archivos.',
    );
  if (currentFamily()?.role === 'reader') {
    for (const album of albumIds) {
      const root = await requireOrganizeAlbum(manager, owner, album);
      const [permit] = await manager.query(
        'SELECT bool_and(family_scope.media_in_root(photo,$2)) AS allowed FROM unnest($1::uuid[]) photo',
        [mediaIds, root],
      );
      if (!permit?.allowed) requireFamilyAdministrator();
    }
  }
  await manager.query(
    `WITH inserted AS (
       INSERT INTO public.album_media (owner_id, album_id, media_id)
       SELECT $1, album_id, media_id FROM unnest($2::uuid[]) album_id
       CROSS JOIN unnest($3::uuid[]) media_id ON CONFLICT DO NOTHING
       RETURNING album_id, media_id
     ), logged AS (
       INSERT INTO public.media_metadata_history (id, owner_id, media_id, actor_id, changes)
       SELECT gen_random_uuid(), $1, media_id, $4,
         jsonb_build_object('referenceAdded', jsonb_build_object('before', NULL, 'after',
           jsonb_build_object('id',album_id,'name',album.name,'kind','album')))
       FROM inserted JOIN public.albums album ON album.owner_id=$1 AND album.id=inserted.album_id RETURNING id
     ) UPDATE albums SET updated_at = now()
       WHERE owner_id = $1 AND id IN (SELECT album_id FROM inserted)`,
    [owner, albumIds, mediaIds, currentFamily()?.authenticated ?? owner],
  );
}

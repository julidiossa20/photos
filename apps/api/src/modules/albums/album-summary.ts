import type { Album, MediaSearch } from '@photos/shared';
import type { DataSource, EntityManager } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import { currentFamily } from '../family/scope.js';
import { mediaSearchConditions } from '../media/search.js';
import { libraryVisibility } from '../media/timeline.js';

export const noAlbum = () =>
  new HttpError(404, 'ALBUM_NOT_FOUND', 'No se encontró el álbum.');
export const smartAlbumMembership = () =>
  new HttpError(
    409,
    'SMART_ALBUM_MEMBERSHIP',
    'El contenido del álbum inteligente se elige con sus reglas.',
  );

export const albumStatistics = `
  LEFT JOIN LATERAL (
    SELECT count(*)::integer AS count
    FROM album_media member
    JOIN media photo ON photo.id = member.media_id AND photo.owner_id = member.owner_id
    WHERE member.album_id = item.id AND member.owner_id = item.owner_id AND photo.trashed_at IS NULL
  ) album_count ON true
  LEFT JOIN LATERAL (
    SELECT photo.id
    FROM album_media member
    JOIN media photo ON photo.id = member.media_id AND photo.owner_id = member.owner_id
    JOIN processing_jobs job ON job.media_id = photo.id AND job.owner_id = photo.owner_id
    WHERE member.album_id = item.id AND member.owner_id = item.owner_id
      AND photo.trashed_at IS NULL AND job.status = 'ready'
    ORDER BY (photo.id = item.cover_id) DESC NULLS LAST, photo.sort_at DESC, photo.id DESC
    LIMIT 1
  ) album_cover ON true`;

export const albumQuery = `
  SELECT item.id, item.name, item.description, item.rules,
    CASE WHEN EXISTS (SELECT 1 FROM media photo WHERE photo.owner_id = item.owner_id AND photo.id = item.cover_id)
      THEN item.cover_id END AS "customCoverId",
    item.folder_id AS "folderId", album_cover.id AS "coverId", album_count.count
  FROM albums item ${albumStatistics}
  WHERE item.owner_id = $1`;

export async function readAlbum(
  db: DataSource | EntityManager,
  owner: string,
  id: string,
) {
  const member = currentFamily()?.role === 'reader';
  const query = member
    ? albumQuery.replace(
        'SELECT item.id,',
        'SELECT COALESCE(family_scope.folder_level(item.folder_id) = \'organize\' AND item.rules IS NULL,false) AS "canOrganize",item.id,',
      )
    : albumQuery;
  const [album]: Album[] = await db.query(`${query} AND item.id = $2`, [
    owner,
    id,
  ]);
  if (!album) throw noAlbum();
  return album.rules
    ? {
        ...album,
        ...(await smartAlbumStats(
          db,
          owner,
          album.rules,
          member ? album.folderId : undefined,
        )),
      }
    : album;
}

export async function smartAlbumStats(
  db: DataSource | EntityManager,
  owner: string,
  rules: MediaSearch,
  restrictFolder?: string | null,
) {
  const parameters = [owner];
  const conditions = [
    libraryVisibility,
    ...mediaSearchConditions(rules, (value) => `$${parameters.push(value)}`),
  ];
  if (restrictFolder !== undefined) {
    parameters.push(restrictFolder ?? '');
    conditions.push(
      `family_scope.media_in_root(item.id,family_scope.root(nullif(${parameters.length},'')::uuid))`,
    );
  }
  const [stats]: { count: number; coverId: string | null }[] = await db.query(
    `SELECT count(*)::integer AS count,
      min(item.id::text) FILTER (WHERE job.status = 'ready') AS "coverId"
     FROM media item JOIN processing_jobs job ON job.owner_id = item.owner_id AND job.media_id = item.id
     WHERE item.owner_id = $1 AND ${conditions.join(' AND ')}`,
    parameters,
  );
  return stats ?? { count: 0, coverId: null };
}

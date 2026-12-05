import type { Album } from '@photos/shared';
import type { DataSource, EntityManager } from 'typeorm';
import { HttpError } from '../../common/errors.js';

export const noAlbum = () =>
  new HttpError(404, 'ALBUM_NOT_FOUND', 'No se encontró el álbum.');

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
  SELECT item.id, item.name, item.description, item.cover_id AS "customCoverId",
    item.folder_id AS "folderId", album_cover.id AS "coverId", album_count.count
  FROM albums item ${albumStatistics}
  WHERE item.owner_id = $1`;

export async function readAlbum(
  db: DataSource | EntityManager,
  owner: string,
  id: string,
) {
  const [album]: Album[] = await db.query(`${albumQuery} AND item.id = $2`, [
    owner,
    id,
  ]);
  if (!album) throw noAlbum();
  return album;
}

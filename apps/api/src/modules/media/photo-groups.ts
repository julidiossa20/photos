import { randomUUID } from 'node:crypto';
import type {
  PhotoGroup,
  PhotoGroupInput,
  PhotoGroupPage,
} from '@photos/shared';
import type { DataSource } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import { recordMediaActivity } from './activity.js';

const activeGroups = `
  SELECT grp.id, grp.kind,
    CASE WHEN bool_or(item.id = grp.representative_id) THEN grp.representative_id END AS "representativeId",
    jsonb_agg(jsonb_build_object('id', item.id, 'title', item.metadata->>'title',
      'originalName', item.metadata->>'originalName') ORDER BY item.id) AS members
  FROM photo_groups grp JOIN photo_group_members member
    ON member.owner_id = grp.owner_id AND member.group_id = grp.id
  JOIN media item ON item.owner_id = member.owner_id AND item.id = member.media_id
  WHERE grp.owner_id = $1 AND item.trashed_at IS NULL
`;
const groupColumns = 'grp.owner_id, grp.id, grp.kind, grp.representative_id';
const groupNotFound = () =>
  new HttpError(404, 'PHOTO_GROUP_NOT_FOUND', 'No se encontró el grupo.');
const photoNotFound = () =>
  new HttpError(404, 'MEDIA_NOT_FOUND', 'No se encontró una de las fotos.');

export async function listPhotoGroups(
  db: DataSource,
  owner: string,
  cursor?: string,
): Promise<PhotoGroupPage> {
  const items: PhotoGroup[] = await db.query(
    `${activeGroups} AND ($2::uuid IS NULL OR grp.id > $2)
     GROUP BY ${groupColumns} ORDER BY grp.id LIMIT 21`,
    [owner, cursor ?? null],
  );
  const nextCursor = items.length > 20 ? (items[19]?.id ?? null) : null;
  return { items: items.slice(0, 20), nextCursor };
}

export async function photoGroupForMedia(
  db: Pick<DataSource, 'query'>,
  owner: string,
  mediaId: string,
) {
  const [group]: PhotoGroup[] = await db.query(
    `${activeGroups} AND grp.id = (
       SELECT group_id FROM photo_group_members WHERE owner_id = $1 AND media_id = $2
     ) GROUP BY ${groupColumns}`,
    [owner, mediaId],
  );
  return group ?? null;
}

export async function createPhotoGroup(
  db: DataSource,
  owner: string,
  { kind, memberIds, representativeId }: PhotoGroupInput,
) {
  await db.transaction(async (manager) => {
    const photos: unknown[] = await manager.query(
      `SELECT id FROM media WHERE owner_id = $1 AND id = ANY($2::uuid[])
        AND trashed_at IS NULL AND metadata->>'kind' = 'photo'
        ORDER BY id FOR SHARE`,
      [owner, memberIds],
    );
    if (photos.length !== memberIds.length) throw photoNotFound();

    const id = randomUUID();
    await manager.query(
      'INSERT INTO photo_groups (owner_id, id, kind, representative_id) VALUES ($1, $2, $3, $4)',
      [owner, id, kind, representativeId],
    );
    const inserted: unknown[] = await manager.query(
      `INSERT INTO photo_group_members (owner_id, group_id, media_id)
       SELECT $1, $2, photo FROM unnest($3::uuid[]) photo ORDER BY photo
       ON CONFLICT (owner_id, media_id) DO NOTHING RETURNING media_id`,
      [owner, id, memberIds],
    );
    if (inserted.length !== memberIds.length)
      throw new HttpError(
        409,
        'PHOTO_ALREADY_GROUPED',
        'Una de las fotos ya pertenece a un grupo. Actualiza la comparación.',
      );
    await recordMediaActivity(
      manager,
      owner,
      memberIds,
      'groupCreated',
      null,
      id,
    );
  });
}

export async function changePhotoRepresentative(
  db: DataSource,
  owner: string,
  id: string,
  representativeId: string,
) {
  await db.transaction(async (manager) => {
    const photos: unknown[] = await manager.query(
      `SELECT item.id FROM media item JOIN photo_group_members member
         ON member.owner_id = item.owner_id AND member.media_id = item.id
       WHERE item.owner_id = $1 AND member.group_id = $2
         AND item.id = $3 AND item.trashed_at IS NULL FOR SHARE OF item`,
      [owner, id, representativeId],
    );
    if (!photos.length) throw photoNotFound();
    const [previous]: { representative_id: string }[] = await manager.query(
      'SELECT representative_id FROM photo_groups WHERE owner_id = $1 AND id = $2 FOR UPDATE',
      [owner, id],
    );
    if (!previous) throw groupNotFound();
    if (previous.representative_id === representativeId) return;
    const rows: unknown[] = await manager.query(
      `WITH changed AS (
         UPDATE photo_groups SET representative_id = $3
         WHERE owner_id = $1 AND id = $2 RETURNING id
       ) SELECT id FROM changed`,
      [owner, id, representativeId],
    );
    if (!rows.length) throw groupNotFound();
    const members: { media_id: string }[] = await manager.query(
      'SELECT media_id FROM photo_group_members WHERE owner_id = $1 AND group_id = $2',
      [owner, id],
    );
    await recordMediaActivity(
      manager,
      owner,
      members.map(({ media_id }) => media_id),
      'groupRepresentative',
      previous.representative_id,
      representativeId,
    );
  });
}

export async function removePhotoGroup(
  db: DataSource,
  owner: string,
  id: string,
) {
  await db.transaction(async (manager) => {
    const [group] = await manager.query(
      'SELECT id FROM photo_groups WHERE owner_id = $1 AND id = $2 FOR UPDATE',
      [owner, id],
    );
    if (!group) throw groupNotFound();
    const members: { media_id: string }[] = await manager.query(
      'SELECT media_id FROM photo_group_members WHERE owner_id = $1 AND group_id = $2',
      [owner, id],
    );
    await manager.query(
      'DELETE FROM photo_groups WHERE owner_id = $1 AND id = $2',
      [owner, id],
    );
    await recordMediaActivity(
      manager,
      owner,
      members.map(({ media_id }) => media_id),
      'groupRemoved',
      id,
      null,
    );
  });
}

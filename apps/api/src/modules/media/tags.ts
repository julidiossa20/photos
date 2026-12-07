import { randomUUID } from 'node:crypto';
import type { MediaTag, MediaTagChange } from '@photos/shared';
import type { DataSource, EntityManager } from 'typeorm';
import { HttpError } from '../../common/errors.js';

export async function lockTags(manager: EntityManager, owner: string) {
  await manager.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('photos:tags:' || $1, 0))",
    [owner],
  );
}

export async function listTags(
  db: DataSource,
  owner: string,
  term: string,
  offset: number,
) {
  const items: MediaTag[] = await db.query(
    `SELECT tag.id, tag.name, count(item.id)::integer AS count FROM media_tags tag
      LEFT JOIN media_tag_memberships membership ON (membership.owner_id, membership.tag_id) = (tag.owner_id, tag.id)
      LEFT JOIN media item ON (item.owner_id, item.id) = (membership.owner_id, membership.media_id)
        AND item.trashed_at IS NULL
        AND (item.metadata->>'archived') IS DISTINCT FROM 'true'
      WHERE tag.owner_id = $1 AND strpos(tag.normalized_name, $2) > 0
      GROUP BY tag.id ORDER BY tag.normalized_name, tag.id LIMIT 51 OFFSET $3`,
    [owner, term.toLowerCase().normalize('NFC').replace(/\s+/gu, ' '), offset],
  );
  return {
    items: items.slice(0, 50),
    nextOffset: items.length > 50 ? offset + 50 : null,
  };
}

const missingTag = () =>
  new HttpError(404, 'TAG_NOT_FOUND', 'No se encontró la etiqueta.');

export async function saveTag(
  db: DataSource,
  owner: string,
  name: string,
  id?: string,
) {
  return db.transaction(async (manager) => {
    await lockTags(manager, owner);
    const normalized = name.toLowerCase().normalize('NFC');
    const duplicate = await manager.query(
      'SELECT id FROM media_tags WHERE owner_id = $1 AND normalized_name = $2 AND id IS DISTINCT FROM $3::uuid',
      [owner, normalized, id ?? null],
    );
    if (duplicate.length)
      throw new HttpError(
        409,
        'TAG_EXISTS',
        'Ya existe una etiqueta con ese nombre.',
      );
    if (!id) {
      const created = { id: randomUUID(), name, count: 0 };
      await manager.query(
        'INSERT INTO media_tags(id, owner_id, name, normalized_name) VALUES ($1, $2, $3, $4)',
        [created.id, owner, name, normalized],
      );
      return created;
    }
    const rows: MediaTag[] = await manager.query(
      `WITH updated AS (
        UPDATE media_tags SET name = $3, normalized_name = $4, updated_at = now()
        WHERE owner_id = $1 AND id = $2 RETURNING id, name
      ) SELECT updated.*, (SELECT count(*)::integer FROM media_tag_memberships member
        JOIN media item ON (item.owner_id, item.id) = (member.owner_id, member.media_id)
        WHERE member.owner_id = $1 AND member.tag_id = updated.id AND item.trashed_at IS NULL
          AND (item.metadata->>'archived') IS DISTINCT FROM 'true') AS count
      FROM updated`,
      [owner, id, name, normalized],
    );
    if (!rows[0]) throw missingTag();
    return rows[0];
  });
}

export async function deleteTag(db: DataSource, owner: string, id: string) {
  await db.transaction(async (manager) => {
    await lockTags(manager, owner);
    await manager.query(
      `UPDATE media item SET metadata_revision = metadata_revision + 1
        WHERE item.owner_id = $1 AND EXISTS (SELECT 1 FROM media_tag_memberships member
        WHERE member.owner_id = $1 AND member.tag_id = $2 AND member.media_id = item.id)`,
      [owner, id],
    );
    await manager.query(
      `INSERT INTO media_metadata_history(id, owner_id, media_id, actor_id, changes)
      SELECT gen_random_uuid(), owner_id, media_id, owner_id,
        jsonb_build_object('tags', jsonb_build_object('removed', tag_id))
      FROM media_tag_memberships WHERE owner_id = $1 AND tag_id = $2`,
      [owner, id],
    );
    const rows = await manager.query(
      'WITH removed AS (DELETE FROM media_tags WHERE owner_id = $1 AND id = $2 RETURNING id) SELECT id FROM removed',
      [owner, id],
    );
    if (!rows.length) throw missingTag();
  });
}

export async function planTags(
  manager: EntityManager,
  owner: string,
  media: string,
  change: MediaTagChange,
) {
  const found: { id: string }[] = await manager.query(
    'SELECT id FROM media_tags WHERE owner_id = $1 AND id = ANY($2::uuid[])',
    [owner, change.ids],
  );
  if (found.length !== change.ids.length) throw missingTag();
  const rows: { tag_id: string }[] = await manager.query(
    'SELECT tag_id FROM media_tag_memberships WHERE owner_id = $1 AND media_id = $2 ORDER BY tag_id',
    [owner, media],
  );
  const before = rows.map(({ tag_id }) => tag_id);
  const next = new Set(change.action === 'replace' ? [] : before);
  for (const id of change.ids) {
    if (change.action === 'remove') next.delete(id);
    else next.add(id);
  }
  if (next.size > 50)
    throw new HttpError(
      409,
      'TAG_LIMIT',
      'Cada archivo admite hasta 50 etiquetas.',
    );
  return { before, after: Array.from(next).sort() };
}

export async function writeTags(
  manager: EntityManager,
  owner: string,
  media: string,
  change: { before: string[]; after: string[] },
) {
  const removed = change.before.filter((id) => !change.after.includes(id));
  const added = change.after.filter((id) => !change.before.includes(id));
  if (removed.length)
    await manager.query(
      'DELETE FROM media_tag_memberships WHERE owner_id = $1 AND media_id = $2 AND tag_id = ANY($3::uuid[])',
      [owner, media, removed],
    );
  if (added.length)
    await manager.query(
      'INSERT INTO media_tag_memberships(owner_id, media_id, tag_id) SELECT $1, $2, unnest($3::uuid[])',
      [owner, media, added],
    );
}

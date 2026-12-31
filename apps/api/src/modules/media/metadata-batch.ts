import { createHash } from 'node:crypto';
import type {
  MediaOrganization,
  MetadataBatch,
  MetadataBatchResult,
  MetadataReview,
} from '@photos/shared';
import type { DataSource } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import type { StorageSettings } from '../storage/volume.js';
import { findMedia } from './catalog.js';
import { editMediaRecord } from './manage.js';
import { syncMetadataSnapshot } from './snapshots.js';
import { lockTags } from './tags.js';

export async function reviewMetadata(
  db: DataSource,
  owner: string,
  ids: string[],
): Promise<MetadataReview> {
  const targets: MetadataReview['targets'] = await db.query(
    `SELECT id, metadata_revision AS revision FROM media
    WHERE owner_id = $1 AND id = ANY($2::uuid[]) AND trashed_at IS NULL ORDER BY id`,
    [owner, ids],
  );
  const [{ operationId }]: [{ operationId: string }] = await db.query(
    'SELECT uuidv7() AS "operationId"',
  );
  const found = new Set(targets.map(({ id }) => id));
  return {
    operationId,
    targets,
    unavailable: ids.filter((id) => !found.has(id)),
  };
}

const errorStatus = new Map<
  string,
  MetadataBatchResult['items'][number]['status']
>([
  ['MEDIA_NOT_FOUND', 'unavailable'],
  ['TAG_NOT_FOUND', 'tag_unavailable'],
  ['TAG_CHANGED', 'tag_changed'],
  ['METADATA_CONFLICT', 'conflict'],
  ['NO_CAPTURE_SOURCE', 'no_source'],
  ['TAG_LIMIT', 'tag_limit'],
]);

export async function applyMetadataBatch(
  db: Pick<DataSource, 'transaction'>,
  storage: StorageSettings,
  owner: string,
  batch: MetadataBatch,
) {
  const targets = [...batch.targets].sort((left, right) =>
    left.id.localeCompare(right.id),
  );
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({ targets, changes: batch.changes }))
    .digest('hex');
  const result = await db.transaction(
    async (manager): Promise<MetadataBatchResult> => {
      await lockTags(manager, owner);
      const previous: {
        fingerprint: string;
        result: MetadataBatchResult;
        expired: boolean;
      }[] = await manager.query(
        'SELECT fingerprint, result, expires_at <= statement_timestamp() AS expired FROM media_metadata_batches WHERE owner_id = $1 AND id = $2',
        [owner, batch.operationId],
      );
      if (previous[0]) {
        if (previous[0].expired) throw expiredOperation();
        if (previous[0].fingerprint !== fingerprint)
          throw new HttpError(
            409,
            'OPERATION_REUSED',
            'La operación ya existe con otros cambios.',
          );
        return previous[0].result;
      }
      const [window]: { expires: Date | null; valid: boolean | null }[] =
        await manager.query(
          `SELECT issued + interval '7 days' AS expires,
            issued <= statement_timestamp() AND issued + interval '7 days' > statement_timestamp() AS valid
         FROM (SELECT uuid_extract_timestamp($1::uuid) AS issued WHERE uuid_extract_version($1::uuid) = 7) operation`,
          [batch.operationId],
        );
      if (!window?.valid) throw expiredOperation();
      await manager.query(
        `WITH expired AS (
           SELECT owner_id, id FROM media_metadata_batches WHERE owner_id = $1 AND expires_at <= statement_timestamp()
           ORDER BY expires_at, id LIMIT 100
         )
         DELETE FROM media_metadata_batches batch USING expired
         WHERE (batch.owner_id, batch.id) = (expired.owner_id, expired.id)`,
        [owner],
      );
      const [usage]: { full: boolean }[] = await manager.query(
        `SELECT EXISTS (SELECT 1 FROM media_metadata_batches
        WHERE owner_id = $1 AND expires_at > statement_timestamp() OFFSET 4999 LIMIT 1) AS full`,
        [owner],
      );
      if (usage?.full)
        throw new HttpError(
          429,
          'METADATA_BATCH_LIMIT',
          'Se alcanzó el límite de operaciones recientes. Intenta de nuevo cuando expiren algunas.',
        );
      const items: MetadataBatchResult['items'] = [];
      for (const { id, revision } of targets) {
        try {
          const applied = await editMediaRecord(
            manager,
            owner,
            id,
            batch.changes,
            revision,
            batch.operationId,
          );
          items.push({ id, status: applied ? 'applied' : 'unchanged' });
        } catch (error) {
          const status =
            error instanceof HttpError
              ? errorStatus.get(error.code)
              : undefined;
          if (!status) throw error;
          items.push({ id, status });
        }
      }
      const result = { items };
      await manager.query(
        'INSERT INTO media_metadata_batches(owner_id, id, fingerprint, result, expires_at) VALUES ($1, $2, $3, $4, $5)',
        [owner, batch.operationId, fingerprint, result, window.expires],
      );
      return result;
    },
  );
  // The pending flag lets reconciliation resume if snapshot storage is offline.
  for (const { id, status } of result.items) {
    if (status === 'applied')
      await syncMetadataSnapshot(db, storage, owner, id).catch(() => undefined);
  }
  return result;
}

function expiredOperation() {
  return new HttpError(
    409,
    'METADATA_BATCH_EXPIRED',
    'La revisión venció. Revisa de nuevo los archivos antes de aplicar cambios.',
  );
}

export async function readMediaOrganization(
  db: DataSource,
  owner: string,
  id: string,
  edit = false,
): Promise<MediaOrganization> {
  await findMedia(db, owner, id);
  const [tags, history] = await Promise.all([
    db.query(
      `SELECT tag.id, tag.name${edit ? ', tag.revision' : ''} FROM media_tag_memberships member
      JOIN media_tags tag ON (tag.owner_id, tag.id) = (member.owner_id, member.tag_id)
      WHERE member.owner_id = $1 AND member.media_id = $2 ORDER BY tag.normalized_name, tag.id`,
      [owner, id],
    ),
    db.query(
      `SELECT id, ARRAY(SELECT jsonb_object_keys(changes)) AS fields, changed_at AS "changedAt",
      CASE WHEN operation_id IS NULL THEN 'individual' ELSE 'batch' END AS mode
      FROM media_metadata_history WHERE owner_id = $1 AND media_id = $2
      ORDER BY changed_at DESC, id DESC LIMIT 30`,
      [owner, id],
    ),
  ]);
  return { tags, history };
}

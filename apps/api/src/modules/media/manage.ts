import { randomUUID } from 'node:crypto';
import type { MediaMetadata, MediaUpdate } from '@photos/shared';
import type { DataSource, EntityManager } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import { currentFamily } from '../family/scope.js';
import { locationsConflict, selectLocation } from '../metadata/location.js';
import { selectCapture } from '../metadata/normalize.js';
import type { StorageSettings } from '../storage/volume.js';
import { findMedia, mediaDetail } from './catalog.js';
import { syncMetadataSnapshot } from './snapshots.js';
import { lockTags, planTags, writeTags } from './tags.js';

function userCandidate<T extends { source: string }>(
  candidates: T[],
  selected: T | null,
) {
  const originals = candidates.filter(
    (candidate) => candidate.source !== 'user',
  );
  return selected ? [selected, ...originals] : originals;
}

function userCapture(value: string): NonNullable<MediaMetadata['capturedAt']> {
  const zoned =
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2}(?:\.\d+)?)?([+-])(\d{2}):?(\d{2})$/.exec(
      value,
    );
  if (!zoned)
    return {
      instant: value,
      localTime: null,
      offsetMinutes: null,
      source: 'user',
    };
  const [, minutes, seconds = ':00', sign, hours, rest] = zoned;
  return {
    instant: new Date(value).toISOString(),
    localTime: `${minutes}${seconds}`,
    offsetMinutes:
      (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(rest)),
    source: 'user',
  };
}

export async function editMedia(
  db: DataSource,
  storage: StorageSettings,
  owner: string,
  id: string,
  changes: MediaUpdate,
) {
  const changed = await db.transaction(async (manager) => {
    if (changes.tags) await lockTags(manager, owner);
    return editMediaRecord(manager, owner, id, changes, changes.revision);
  });
  if (changed)
    await syncMetadataSnapshot(db, storage, owner, id).catch(() => undefined);
  return mediaDetail(await findMedia(db, owner, id));
}

export async function editMediaRecord(
  manager: EntityManager,
  owner: string,
  id: string,
  changes: MediaUpdate,
  revision?: number,
  operationId?: string,
) {
  const records: {
    metadata: MediaMetadata;
    favorite: boolean;
    trashed_at: Date | null;
    metadata_revision: number;
  }[] = await manager.query(
    'SELECT metadata, favorite, trashed_at, metadata_revision FROM media WHERE owner_id = $1 AND id = $2 FOR UPDATE',
    [owner, id],
  );
  const row = records[0];
  if (!row || (operationId && row.trashed_at))
    throw new HttpError(404, 'MEDIA_NOT_FOUND', 'No se encontró el archivo.');
  if (revision !== undefined && revision !== row.metadata_revision)
    throw new HttpError(
      409,
      'METADATA_CONFLICT',
      'El archivo cambió después de la revisión.',
    );
  const metadata = row.metadata;
  const before = structuredClone(metadata);
  if (changes.title !== undefined) metadata.title = changes.title;
  if (changes.archived !== undefined) metadata.archived = changes.archived;
  if (changes.description !== undefined) {
    metadata.description = changes.description
      ? { text: changes.description, source: 'user' }
      : null;
    metadata.candidates.description = userCandidate(
      metadata.candidates.description,
      metadata.description,
    );
  }
  if (changes.capturedAt !== undefined) {
    delete metadata.partialCapture;
    metadata.capturedAt = changes.capturedAt
      ? userCapture(changes.capturedAt)
      : null;
    metadata.candidates.capturedAt = userCandidate(
      metadata.candidates.capturedAt,
      metadata.capturedAt,
    );
  }
  if (changes.captureDate !== undefined) {
    const date = changes.captureDate;
    const originals = userCandidate(metadata.candidates.capturedAt, null);
    const original = selectCapture(originals);
    if (date?.precision === 'original' && !original)
      throw new HttpError(
        409,
        'NO_CAPTURE_SOURCE',
        'El archivo no tiene una fecha original.',
      );
    delete metadata.partialCapture;
    metadata.capturedAt =
      date?.precision === 'original' ? (original ?? null) : null;
    metadata.candidates.capturedAt = originals;
    if (date && date.precision !== 'original') metadata.partialCapture = date;
  }
  if (changes.location !== undefined) {
    metadata.location = changes.location
      ? { ...changes.location, source: 'user' }
      : null;
    metadata.candidates.location = userCandidate(
      metadata.candidates.location,
      metadata.location,
    );
  }
  if (changes.restoreLocation) {
    const originals = userCandidate(metadata.candidates.location, null);
    const original = selectLocation(originals);
    if (!original)
      throw new HttpError(
        409,
        'NO_LOCATION_SOURCE',
        'El archivo no tiene una ubicación original.',
      );
    metadata.location = original;
    metadata.candidates.location = originals;
  }
  if (changes.location !== undefined || changes.restoreLocation) {
    metadata.conflicts = metadata.conflicts.filter(
      (field) => field !== 'location',
    );
    if (locationsConflict(metadata.candidates.location))
      metadata.conflicts.push('location');
  }
  const tags = changes.tags
    ? await planTags(manager, owner, id, changes.tags)
    : undefined;
  const history: Record<string, { before: unknown; after: unknown }> = {};
  function record(field: string, previous: unknown, next: unknown) {
    if (JSON.stringify(previous) !== JSON.stringify(next))
      history[field] = { before: previous ?? null, after: next ?? null };
  }
  record('title', before.title, metadata.title);
  record('description', before.description, metadata.description);
  record(
    'captureDate',
    before.partialCapture ?? before.capturedAt,
    metadata.partialCapture ?? metadata.capturedAt,
  );
  record('location', before.location, metadata.location);
  record('archived', before.archived, metadata.archived);
  if (tags) record('tags', tags.before, tags.after);
  const now = new Date().toISOString();
  metadata.modifiedAt = now;
  const trashed =
    changes.trashed === undefined
      ? row.trashed_at
      : changes.trashed
        ? (row.trashed_at ?? now)
        : null;
  if (trashed !== row.trashed_at) record('trash', row.trashed_at, trashed);
  const favorite = changes.favorite ?? row.favorite;
  if (
    !Object.keys(history).length &&
    before.archived === metadata.archived &&
    favorite === row.favorite &&
    trashed === row.trashed_at
  )
    return false;
  if (tags && history.tags) await writeTags(manager, owner, id, tags);
  if (Object.keys(history).length)
    await manager.query(
      `INSERT INTO media_metadata_history(id, owner_id, media_id, actor_id, operation_id, changes)
        VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        randomUUID(),
        owner,
        id,
        currentFamily()?.actor ?? owner,
        operationId ?? null,
        history,
      ],
    );
  await manager.query(
    `UPDATE media SET metadata = $3, favorite = $4, trashed_at = $5,
      sort_at = $6, snapshot_pending = true, metadata_revision = metadata_revision + 1
      WHERE owner_id = $1 AND id = $2`,
    [
      owner,
      id,
      metadata,
      favorite,
      trashed,
      metadata.capturedAt?.instant ?? metadata.importedAt ?? now,
    ],
  );
  return true;
}

export async function removeFromCatalog(
  db: DataSource,
  owner: string,
  id: string,
) {
  await db.transaction(async (manager) => {
    await lockTags(manager, owner);
    const records: { trashed_at: Date | null }[] = await manager.query(
      'SELECT trashed_at FROM media WHERE owner_id = $1 AND id = $2 FOR UPDATE',
      [owner, id],
    );
    if (!records[0])
      throw new HttpError(404, 'MEDIA_NOT_FOUND', 'No se encontró el archivo.');
    if (!records[0].trashed_at)
      throw new HttpError(
        409,
        'MEDIA_NOT_TRASHED',
        'Primero mueve el archivo a la papelera.',
      );
    if (currentFamily()) {
      const [pending] = await manager.query(
        `SELECT 1 FROM public.family_contributions WHERE owner_id = $1 AND media_id = $2 AND state = 'pending'
         UNION ALL SELECT 1 FROM public.family_removals WHERE owner_id = $1 AND media_id = $2 AND state = 'pending' LIMIT 1`,
        [owner, id],
      );
      if (pending)
        throw new HttpError(
          409,
          'MEDIA_CONSERVATION_REQUIRED',
          'Resuelve las aportaciones y solicitudes pendientes antes de eliminar el archivo.',
        );
    }
    await manager.query(
      'UPDATE import_entries SET media_id = NULL WHERE owner_id = $1 AND media_id = $2',
      [owner, id],
    );
    await manager.query('DELETE FROM media WHERE owner_id = $1 AND id = $2', [
      owner,
      id,
    ]);
  });
}

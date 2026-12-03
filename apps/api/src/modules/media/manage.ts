import type { MediaMetadata, MediaUpdate } from '@photos/shared';
import type { DataSource } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import type { StorageSettings } from '../storage/volume.js';
import { findMedia, publicMedia } from './catalog.js';
import { syncMetadataSnapshot } from './snapshots.js';

function userCandidate<T extends { source: string }>(
  candidates: T[],
  selected: T | null,
) {
  const originals = candidates.filter(
    (candidate) => candidate.source !== 'user',
  );
  return selected ? [selected, ...originals] : originals;
}

export async function editMedia(
  db: DataSource,
  storage: StorageSettings,
  owner: string,
  id: string,
  changes: MediaUpdate,
) {
  await db.transaction(async (manager) => {
    const records: {
      metadata: MediaMetadata;
      favorite: boolean;
      trashed_at: Date | null;
    }[] = await manager.query(
      'SELECT metadata, favorite, trashed_at FROM media WHERE owner_id = $1 AND id = $2 FOR UPDATE',
      [owner, id],
    );
    const row = records[0];
    if (!row)
      throw new HttpError(404, 'MEDIA_NOT_FOUND', 'No se encontró el archivo.');
    const metadata = row.metadata;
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
      metadata.capturedAt = changes.capturedAt
        ? {
            instant: changes.capturedAt,
            localTime: null,
            offsetMinutes: null,
            source: 'user',
          }
        : null;
      metadata.candidates.capturedAt = userCandidate(
        metadata.candidates.capturedAt,
        metadata.capturedAt,
      );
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
    const now = new Date().toISOString();
    metadata.modifiedAt = now;
    const trashed =
      changes.trashed === undefined
        ? row.trashed_at
        : changes.trashed
          ? (row.trashed_at ?? now)
          : null;
    await manager.query(
      `UPDATE media SET metadata = $3, favorite = $4, trashed_at = $5,
      sort_at = $6, snapshot_pending = true WHERE owner_id = $1 AND id = $2`,
      [
        owner,
        id,
        metadata,
        changes.favorite ?? row.favorite,
        trashed,
        metadata.capturedAt?.instant ?? metadata.importedAt ?? now,
      ],
    );
  });
  await syncMetadataSnapshot(db, storage, owner, id).catch(() => undefined);
  return publicMedia(await findMedia(db, owner, id));
}

export async function removeFromCatalog(
  db: DataSource,
  owner: string,
  id: string,
) {
  await db.transaction(async (manager) => {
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

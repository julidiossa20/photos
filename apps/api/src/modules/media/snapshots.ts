import { mkdtemp, open, rename } from 'node:fs/promises';
import { join } from 'node:path';
import type { MediaMetadata } from '@photos/shared';
import type { DataSource } from 'typeorm';
import {
  checkVolume,
  ensureDirectory,
  removeTemporary,
  type StorageSettings,
  syncDirectory,
} from '../storage/volume.js';

export async function syncMetadataSnapshot(
  db: Pick<DataSource, 'transaction'>,
  storage: StorageSettings,
  ownerId: string,
  mediaId: string,
) {
  return db.transaction(async (manager) => {
    const rows: { metadata: MediaMetadata }[] = await manager.query(
      'SELECT metadata FROM media WHERE owner_id = $1 AND id = $2 AND snapshot_pending FOR UPDATE',
      [ownerId, mediaId],
    );
    const pending = rows[0];
    if (!pending) return false;
    const device = await checkVolume(storage);
    const root = join(storage.root, 'metadata');
    const directory = join(root, ownerId);
    await ensureDirectory(root, device);
    await ensureDirectory(directory, device);
    const temporary = await mkdtemp(join(storage.root, 'temporary', 'write-'));
    const staged = join(temporary, 'data');
    try {
      const handle = await open(staged, 'wx', 0o600);
      try {
        await handle.writeFile(
          `${JSON.stringify(pending.metadata, null, 2)}\n`,
        );
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(staged, join(directory, `${mediaId}.json`));
      await syncDirectory(directory);
      await manager.query(
        'UPDATE media SET snapshot_pending = false WHERE owner_id = $1 AND id = $2',
        [ownerId, mediaId],
      );
    } finally {
      await removeTemporary(temporary);
    }
    return true;
  });
}

export async function reconcileMetadataSnapshots(
  db: DataSource,
  storage: StorageSettings,
  owner?: string,
) {
  let repaired = 0;
  let failed = 0;
  let after: string | null = null;
  for (;;) {
    const rows: { id: string; owner_id: string }[] = await db.query(
      'SELECT id, owner_id FROM media WHERE snapshot_pending AND ($1::uuid IS NULL OR id > $1) AND ($2::uuid IS NULL OR owner_id = $2) ORDER BY id LIMIT 100',
      [after, owner ?? null],
    );
    if (!rows.length) return { repaired, failed };
    for (const row of rows) {
      try {
        if (await syncMetadataSnapshot(db, storage, row.owner_id, row.id))
          repaired++;
      } catch {
        failed++;
      }
      after = row.id;
    }
  }
}

import { opendir } from 'node:fs/promises';
import { join } from 'node:path';
import type { StorageOverview } from '@photos/shared';
import type { DataSource } from 'typeorm';
import { hasCode } from './errors.js';
import {
  checkVolume,
  inspectDirectory,
  openRegularFile,
  type StorageSettings,
} from './volume.js';

type Usage = { count: number; bytes: string };
const mediaDirectory = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const derivativeNames = ['thumbnail.jpg', 'preview.jpg', 'video.mp4'];

async function derivativeUsage(
  storage: StorageSettings,
  owner: string,
  group: 'derivatives' | 'document-previews',
  signal?: AbortSignal,
) {
  const device = await checkVolume(storage);
  const root = join(storage.root, group);
  const directory = join(root, owner);
  const usage = { count: 0, bytes: 0 };
  try {
    await inspectDirectory(root, device);
    await inspectDirectory(directory, device);
    for await (const entry of await opendir(directory)) {
      signal?.throwIfAborted();
      if (!entry.isDirectory() || !mediaDirectory.test(entry.name)) continue;
      const folder = join(directory, entry.name);
      try {
        await inspectDirectory(folder, device);
        const measure = async (name: string) => {
          try {
            const file = await openRegularFile(join(folder, name), device);
            await file.handle.close();
            usage.count++;
            usage.bytes += file.size;
          } catch (failure) {
            if (!hasCode(failure, 'ENOENT')) throw failure;
          }
        };
        if (group === 'derivatives') {
          for (const name of derivativeNames) await measure(name);
        } else {
          for await (const page of await opendir(folder)) {
            signal?.throwIfAborted();
            if (page.isFile() && /^[1-9][0-9]*\.png$/.test(page.name))
              await measure(page.name);
          }
        }
      } catch (failure) {
        if (!hasCode(failure, 'ENOENT')) throw failure;
      }
    }
  } catch (failure) {
    if (!hasCode(failure, 'ENOENT')) throw failure;
  }
  return usage;
}

export async function storageOverview(
  db: DataSource,
  storage: StorageSettings,
  owner: string,
  signal?: AbortSignal,
): Promise<StorageOverview> {
  const [results, largest, derivatives, documentPreviews, [recipeImages]] =
    await Promise.all([
      db.query<
        {
          kind:
            | 'photographs'
            | 'videos'
            | 'documents'
            | 'trash'
            | 'unlinked'
            | 'registered'
            | 'photos'
            | 'shared';
          count: number;
          bytes: string;
        }[]
      >(
        `SELECT usage.kind, count(*)::integer AS count, sum(object.size_bytes)::text AS bytes
        FROM media_objects object LEFT JOIN media item
          ON item.owner_id = object.owner_id AND item.sha256 = object.sha256
        CROSS JOIN LATERAL (
          SELECT count(*)::int AS linked, COALESCE(bool_and(doc.trashed_at IS NOT NULL),false) AS trashed
          FROM public.documents doc WHERE doc.owner_id=object.owner_id AND doc.sha256=object.sha256
        ) documents
        CROSS JOIN LATERAL (VALUES
          ('registered'),
          (CASE WHEN item.id IS NOT NULL AND documents.linked>0 THEN 'shared'
            WHEN item.id IS NOT NULL THEN 'photos'
            WHEN documents.linked>0 THEN 'documents' END),
          (CASE WHEN item.id IS NOT NULL AND object.mime LIKE 'image/%' THEN 'photographs'
            WHEN item.id IS NOT NULL AND object.mime LIKE 'video/%' THEN 'videos' END),
          (CASE WHEN (item.id IS NOT NULL OR documents.linked>0)
            AND (item.id IS NULL OR item.trashed_at IS NOT NULL)
            AND (documents.linked=0 OR documents.trashed) THEN 'trash' END),
          (CASE WHEN item.id IS NULL AND documents.linked=0 THEN 'unlinked' END)
        ) usage(kind)
        WHERE object.owner_id = $1 AND usage.kind IS NOT NULL GROUP BY usage.kind`,
        [owner],
      ),
      db.query<
        (Omit<StorageOverview['largest'][number], 'bytes'> & {
          bytes: string;
        })[]
      >(
        `SELECT item.id, COALESCE(item.metadata->>'title', item.metadata->>'originalName') AS name,
        object.size_bytes AS bytes, item.trashed_at IS NOT NULL AS trashed
        FROM media item JOIN media_objects object USING (owner_id, sha256)
        WHERE item.owner_id = $1 ORDER BY object.size_bytes DESC, item.id LIMIT 20`,
        [owner],
      ),
      derivativeUsage(storage, owner, 'derivatives', signal).catch(() => null),
      derivativeUsage(storage, owner, 'document-previews', signal).catch(
        () => null,
      ),
      db.query<Usage[]>(
        `SELECT count(*)::integer AS count, sum(octet_length(image))::text AS bytes
        FROM home.recipe_images WHERE owner_id=$1 AND image IS NOT NULL`,
        [owner],
      ),
    ]);
  const usage = (row?: Usage) => ({
    count: row?.count ?? 0,
    bytes: Number(row?.bytes ?? 0),
  });
  const totals = new Map(results.map((row) => [row.kind, row]));
  return {
    photographs: usage(totals.get('photographs')),
    videos: usage(totals.get('videos')),
    documents: usage(totals.get('documents')),
    inventory: {
      registered: usage(totals.get('registered')),
      photos: usage(totals.get('photos')),
      shared: usage(totals.get('shared')),
      documentPreviews,
      recipeImages: usage(recipeImages),
    },
    trash: usage(totals.get('trash')),
    unlinked: usage(totals.get('unlinked')),
    derivatives,
    largest: largest.map((row) => ({ ...row, bytes: Number(row.bytes) })),
  };
}

import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import type {
  MediaItem,
  MediaMetadata,
  MediaMime,
  MediaPeriod,
  MediaSearch,
  MediaTimelineScope,
  MediaView,
  ReviewState,
} from '@photos/shared';
import { mediaPeriodSchema, mediaTimelineTimeSchema } from '@photos/shared';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { currentFamily } from '../family/scope.js';
import { extractMetadata } from '../metadata/extract.js';
import { withStagedOriginal } from '../storage/originals.js';
import type { StorageSettings } from '../storage/volume.js';
import { mediaSearchConditions } from './search.js';
import { syncMetadataSnapshot } from './snapshots.js';
import {
  captureMonthSql,
  captureTieSql,
  captureTimeSql,
  libraryVisibility,
} from './timeline.js';

type CatalogRow = {
  metadata_revision: number;
  review_state: ReviewState;
  review_revision: number;
  reviewed_at: Date | null;
  id: string;
  cursor_sort_at: string;
  metadata: MediaMetadata;
  sha256: string;
  mime: MediaMime;
  size_bytes: string;
  processing_status: 'pending' | 'running' | 'ready' | 'failed';
  favorite: boolean;
  trashed_at: Date | null;
  cursor_period: MediaPeriod | '';
  cursor_capture: string;
};

const sourceInput = z.strictObject({
  ownerId: z.uuid(),
  sourceKey: z.string().min(1).max(1024),
  originalName: z.string().min(1).max(1024),
});

export async function registerOriginal(
  db: Pick<DataSource, 'transaction'>,
  storage: StorageSettings,
  {
    input,
    expectedBytes,
    signal,
    takeout,
    ...origin
  }: {
    ownerId: string;
    sourceKey: string;
    originalName: string;
    input: Readable;
    expectedBytes?: number;
    signal?: AbortSignal;
    takeout?: unknown;
  },
) {
  const { ownerId, sourceKey, originalName } = sourceInput.parse(origin);
  const contribution = currentFamily()?.role === 'collaborator';
  const { id, reused, duplicateContribution } = await withStagedOriginal(
    storage,
    {
      libraryId: ownerId,
      input,
      expectedBytes,
      signal,
    },
    async (original, publish) => {
      const extracted = await extractMetadata(original.path, {
        originalName,
        takeout,
      });
      const now = new Date().toISOString();
      return db.transaction(async (manager) => {
        if (!currentFamily()) {
          const [account] = await manager.query(
            "SELECT id FROM users WHERE id = $1 AND state = 'active' AND NOT password_temporary FOR SHARE",
            [ownerId],
          );
          if (!account)
            throw new HttpError(
              403,
              'ACCOUNT_INACTIVE',
              'La cuenta no está disponible.',
            );
        }
        if (storage.quotaBytes !== undefined) {
          await manager.query(
            'SELECT id FROM libraries WHERE id = $1 FOR NO KEY UPDATE',
            [ownerId],
          );
          const [quota]: { allowed: boolean }[] = await manager.query(
            `SELECT EXISTS (SELECT 1 FROM media_objects WHERE owner_id = $1 AND sha256 = $2)
          OR COALESCE(sum(size_bytes), 0) + $3::bigint <= $4::bigint AS allowed
          FROM media_objects WHERE owner_id = $1`,
            [ownerId, original.sha256, original.size, storage.quotaBytes],
          );
          if (!quota?.allowed)
            throw new HttpError(
              413,
              'LIBRARY_QUOTA',
              'La biblioteca alcanzó su cuota de almacenamiento.',
            );
        }
        const published = await publish();
        await manager.query(
          `
      INSERT INTO media_objects (owner_id, sha256, size_bytes, mime)
      VALUES ($1, $2, $3, $4) ON CONFLICT (owner_id, sha256) DO NOTHING
    `,
          [ownerId, original.sha256, original.size, original.mime],
        );
        const proposedId = randomUUID();
        const metadata = {
          ...extracted.metadata,
          id: proposedId,
          sha256: original.sha256,
          importedAt: now,
          modifiedAt: now,
        };
        await manager.query(
          `
      INSERT INTO media (id, owner_id, sha256, sort_at, metadata)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT (owner_id, sha256) DO NOTHING
    `,
          [
            proposedId,
            ownerId,
            original.sha256,
            metadata.capturedAt?.instant ?? now,
            metadata,
          ],
        );
        const entries: { id: string }[] = await manager.query(
          'SELECT id FROM media WHERE owner_id = $1 AND sha256 = $2',
          [ownerId, original.sha256],
        );
        const entry = entries[0];
        if (contribution && entry?.id !== proposedId)
          return { id: proposedId, reused: false, duplicateContribution: true };
        if (!entry && currentFamily())
          throw new HttpError(
            409,
            'IMPORT_UNAVAILABLE',
            'No se pudo incorporar este archivo.',
          );
        if (!entry)
          throw new Error('El catálogo no pudo confirmar el original.');
        await manager.query(
          `
      INSERT INTO media_sources (id, owner_id, media_id, source_key, metadata, private_tags, imported_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (owner_id, source_key) DO NOTHING
    `,
          [
            randomUUID(),
            ownerId,
            entry.id,
            sourceKey,
            { ...metadata, id: entry.id },
            extracted.privateTags,
            currentFamily()?.actor ?? ownerId,
          ],
        );
        const sources: { media_id: string }[] = await manager.query(
          'SELECT media_id FROM media_sources WHERE owner_id = $1 AND source_key = $2',
          [ownerId, sourceKey],
        );
        if (sources[0]?.media_id !== entry.id)
          throw new HttpError(
            409,
            'SOURCE_CONFLICT',
            'La fuente ya corresponde a otro archivo.',
          );
        await manager.query(
          'INSERT INTO processing_jobs (media_id, owner_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [entry.id, ownerId],
        );
        return {
          id: entry.id,
          reused: contribution ? false : published.reused,
          duplicateContribution: false,
        };
      });
    },
  );

  if (duplicateContribution) return { id, reused, snapshotPending: false };
  try {
    await syncMetadataSnapshot(db, storage, ownerId, id);
    return { id, reused, snapshotPending: false };
  } catch {
    return { id, reused, snapshotPending: true };
  }
}

const select = `
  SELECT item.id, item.metadata_revision, item.review_state, item.review_revision, item.reviewed_at,
    to_char(item.sort_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_sort_at,
    ${captureMonthSql} AS cursor_period,
    ${captureTimeSql} AS cursor_capture,
    item.metadata, original.sha256, original.mime, original.size_bytes,
    processing.status AS processing_status, item.favorite, item.trashed_at
  FROM media item JOIN media_objects original USING (owner_id, sha256)
  JOIN processing_jobs processing ON processing.media_id = item.id AND processing.owner_id = item.owner_id
  WHERE item.owner_id = $1
`;

export const mediaCursorSchema = z.strictObject({
  sortAt: z.iso.datetime(),
  id: z.uuid(),
  period: mediaPeriodSchema.optional(),
  captureTime: mediaTimelineTimeSchema.optional(),
});
type MediaCursor = z.infer<typeof mediaCursorSchema>;

export async function listMedia(
  db: DataSource,
  ownerId: string,
  limit: number,
  cursor?: MediaCursor,
  view: MediaView = 'library',
  albumId?: string,
  search: MediaSearch = {},
  excludeAlbumId?: string,
  timeline?: MediaTimelineScope,
  only?: string[],
  importId?: string,
) {
  const filter = {
    library: albumId ? 'item.trashed_at IS NULL' : libraryVisibility,
    favorites: 'item.trashed_at IS NULL AND item.favorite',
    archive: "item.trashed_at IS NULL AND item.metadata->>'archived' = 'true'",
    trash: 'item.trashed_at IS NOT NULL',
  }[view];
  const [album]: { rules: MediaSearch | null }[] = albumId
    ? await db.query(
        'SELECT rules FROM albums WHERE owner_id = $1 AND id = $2',
        [ownerId, albumId],
      )
    : [];
  const parameters: (string | number)[] = [ownerId];
  const sortKey = timeline ? captureTieSql : 'item.sort_at';
  const bind = (value: string | number) => `$${parameters.push(value)}`;
  const conditions = [filter, ...mediaSearchConditions(search, bind)];
  if (album?.rules) {
    conditions.push(
      libraryVisibility,
      ...mediaSearchConditions(album.rules, bind),
    );
  } else if (albumId) {
    conditions.push(`EXISTS (
      SELECT 1 FROM album_media member WHERE member.album_id = ${bind(albumId)}
        AND member.owner_id = item.owner_id AND member.media_id = item.id
    )`);
  }
  if (only)
    conditions.push(
      `item.id = ANY(string_to_array(${bind(only.join(','))}, ',')::uuid[])`,
    );
  if (importId)
    conditions.push(`EXISTS (
      SELECT 1 FROM import_entries entry
      WHERE entry.owner_id = item.owner_id
        AND entry.job_id = ${bind(importId)}
        AND entry.media_id = item.id
        AND entry.status = 'finished'
    )`);
  if (timeline && timeline !== 'all')
    conditions.push(
      `${captureMonthSql} = ${bind(timeline === 'unknown' ? '' : timeline)}`,
    );
  if (excludeAlbumId)
    conditions.push(`NOT EXISTS (
      SELECT 1 FROM album_media member WHERE member.owner_id = item.owner_id
        AND member.media_id = item.id AND member.album_id = ${bind(excludeAlbumId)}
    )`);
  if (cursor) {
    const withPeriod = timeline === 'all' && cursor.period !== undefined;
    const timeKey =
      timeline && cursor.captureTime !== undefined ? `${captureTimeSql}, ` : '';
    const timeValue = timeKey ? `${bind(cursor.captureTime ?? '')}, ` : '';
    const periodKey = withPeriod ? `${captureMonthSql}, ` : '';
    const periodValue = withPeriod
      ? `${bind(cursor.period === 'unknown' ? '' : (cursor.period ?? ''))}, `
      : '';
    const partial =
      timeline && [4, 7, 10].includes(cursor.captureTime?.length ?? 0);
    const sortValue = partial
      ? "'-infinity'::timestamptz"
      : bind(cursor.sortAt);
    conditions.push(
      `(${periodKey}${timeKey}${sortKey}, item.id) < (${periodValue}${timeValue}${sortValue}, ${bind(cursor.id)})`,
    );
  }
  const order = [
    timeline === 'all' ? `${captureMonthSql} DESC` : '',
    timeline ? `${captureTimeSql} DESC` : '',
    `${sortKey} DESC`,
    'item.id DESC',
  ]
    .filter(Boolean)
    .join(', ');
  const rows: CatalogRow[] = await db.query(
    `${select} AND ${conditions.join(' AND ')}
      ORDER BY ${order} LIMIT ${bind(limit + 1)}`,
    parameters,
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const nextCursor =
    last && rows.length > limit
      ? {
          sortAt: last.cursor_sort_at,
          id: last.id,
          ...(timeline ? { captureTime: last.cursor_capture } : {}),
          ...(timeline === 'all'
            ? { period: last.cursor_period || 'unknown' }
            : {}),
        }
      : null;
  return { items: page.map(publicMedia), nextCursor };
}

export async function findMedia(db: DataSource, ownerId: string, id: string) {
  const rows: CatalogRow[] = await db.query(`${select} AND item.id = $2`, [
    ownerId,
    id,
  ]);
  const item = rows[0];
  if (!item)
    throw new HttpError(404, 'MEDIA_NOT_FOUND', 'No se encontró el archivo.');
  return item;
}

export function publicMedia(item: CatalogRow): MediaItem {
  const {
    kind,
    title,
    originalName,
    capturedAt,
    width,
    height,
    archived,
    description,
    video,
  } = item.metadata;
  return {
    revision: item.metadata_revision,
    review: {
      state: item.review_state,
      revision: item.review_revision,
      reviewedAt: item.reviewed_at?.toISOString() ?? null,
    },
    id: item.id,
    kind,
    mime: item.mime,
    size: Number(item.size_bytes),
    title,
    originalName,
    capturedAt: capturedAt?.instant ?? null,
    localTime: capturedAt?.localTime ?? null,
    ...(item.metadata.partialCapture
      ? { partialCapture: item.metadata.partialCapture }
      : {}),
    width,
    height,
    archived,
    description: description?.text ?? null,
    durationSeconds: video?.durationSeconds ?? null,
    processingStatus: item.processing_status,
    camera: item.metadata.camera
      ? { make: item.metadata.camera.make, model: item.metadata.camera.model }
      : null,
    captureSource: item.metadata.partialCapture
      ? 'user'
      : (item.metadata.capturedAt?.source ?? null),
    hasLocation: item.metadata.location !== null,
    favorite: item.favorite,
    trashedAt: item.trashed_at?.toISOString() ?? null,
    modifiedAt: item.metadata.modifiedAt,
    conflicts: item.metadata.conflicts,
  };
}

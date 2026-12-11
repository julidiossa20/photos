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
    suggestedFolders = [],
    importedBy,
    ...origin
  }: {
    ownerId: string;
    sourceKey: string;
    originalName: string;
    input: Readable;
    expectedBytes?: number;
    signal?: AbortSignal;
    takeout?: unknown;
    suggestedFolders?: string[];
    importedBy?: string;
  },
) {
  const { ownerId, sourceKey, originalName } = sourceInput.parse(origin);
  const scope = currentFamily();
  const contribution = scope?.intake && scope.role !== 'administrator';
  const { id, reused, snapshot } = await withStagedOriginal(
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
            `SELECT library.id FROM libraries library WHERE library.id = $1 AND (
              (library.personal_owner IS NULL AND EXISTS (SELECT 1 FROM family_members member
                JOIN users account ON account.id = member.user_id WHERE member.library_id = library.id
                  AND member.accepted AND member.role = 'administrator' AND account.state = 'active' AND NOT account.password_temporary
                  AND ($2::uuid IS NULL OR (account.id = $2 AND EXISTS (SELECT 1 FROM sessions session
                    WHERE session.user_id = account.id AND session.family_admin_mode AND session.revoked_at IS NULL
                      AND session.expires_at > now())))))
              OR EXISTS (SELECT 1 FROM users account WHERE account.id = library.personal_owner
                AND account.state = 'active' AND NOT account.password_temporary)) FOR SHARE OF library`,
            [ownerId, importedBy ?? null],
          );
          if (!account)
            throw new HttpError(
              403,
              'ACCOUNT_INACTIVE',
              'La cuenta no está disponible.',
            );
        }
        if (contribution && suggestedFolders.length) {
          const allowed = await manager.query(
            `SELECT folder.id FROM public.album_folders folder
              WHERE folder.owner_id = $1 AND folder.parent_id IS NULL AND folder.id = ANY($2::uuid[])
                AND family_scope.folder_level(folder.id) IS NOT NULL`,
            [ownerId, suggestedFolders],
          );
          if (allowed.length !== suggestedFolders.length)
            throw new HttpError(
              404,
              'FAMILY_RESOURCE_NOT_FOUND',
              'No se encontró una carpeta sugerida.',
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
      INSERT INTO public.media_objects (owner_id, sha256, size_bytes, mime)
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
      INSERT INTO public.media (id, owner_id, sha256, sort_at, metadata)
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
          'SELECT id FROM public.media WHERE owner_id = $1 AND sha256 = $2',
          [ownerId, original.sha256],
        );
        const entry = entries[0];
        if (!entry && currentFamily())
          throw new HttpError(
            409,
            'IMPORT_UNAVAILABLE',
            'No se pudo incorporar este archivo.',
          );
        if (!entry)
          throw new Error('El catálogo no pudo confirmar el original.');
        if (!contribution && scope?.role === 'administrator')
          await manager.query(
            "UPDATE public.media SET contribution_state = 'published' WHERE owner_id = $1 AND id = $2 AND trashed_at IS NULL AND contribution_state <> 'published'",
            [ownerId, entry.id],
          );
        if (contribution) {
          const [receipt] = await manager.query(
            `INSERT INTO public.family_contributions (owner_id,media_id,user_id,source_key,title,sha256,suggested_folders)
             VALUES ($1,$2,$3,$4,$5,$6,$7)
             ON CONFLICT (owner_id,user_id,source_key) DO UPDATE SET source_key = excluded.source_key
             WHERE family_contributions.media_id = excluded.media_id RETURNING id`,
            [
              ownerId,
              entry.id,
              scope.actor,
              sourceKey,
              originalName,
              original.sha256,
              suggestedFolders,
            ],
          );
          if (!receipt)
            throw new HttpError(
              409,
              'SOURCE_CONFLICT',
              'La fuente ya corresponde a otro archivo.',
            );
        }
        const storedSource = contribution
          ? `member:${scope.actor}:${sourceKey}`
          : sourceKey;
        await manager.query(
          `
      INSERT INTO public.media_sources (id, owner_id, media_id, source_key, metadata, private_tags, imported_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (owner_id, source_key) DO NOTHING
    `,
          [
            randomUUID(),
            ownerId,
            entry.id,
            storedSource,
            { ...metadata, id: entry.id },
            extracted.privateTags,
            scope?.actor ?? importedBy ?? ownerId,
          ],
        );
        const sources: { media_id: string }[] = await manager.query(
          'SELECT media_id FROM public.media_sources WHERE owner_id = $1 AND source_key = $2',
          [ownerId, storedSource],
        );
        if (sources[0]?.media_id !== entry.id)
          throw new HttpError(
            409,
            'SOURCE_CONFLICT',
            'La fuente ya corresponde a otro archivo.',
          );
        await manager.query(
          'INSERT INTO public.processing_jobs (media_id, owner_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [entry.id, ownerId],
        );
        return {
          id: entry.id,
          reused: contribution ? false : published.reused,
          snapshot: !contribution || entry.id === proposedId,
        };
      });
    },
  );

  if (!snapshot) return { id, reused, snapshotPending: false };
  try {
    await syncMetadataSnapshot(db, storage, ownerId, id);
    return { id, reused, snapshotPending: false };
  } catch {
    return { id, reused, snapshotPending: true };
  }
}

const favorite = `EXISTS (SELECT 1 FROM public.family_favorites preferred
  WHERE preferred.owner_id = item.owner_id AND preferred.media_id = item.id AND preferred.user_id = family_scope.actor())`;
const favoriteSql = () => (currentFamily() ? favorite : 'item.favorite');

const select = () => `
  SELECT item.id, item.metadata_revision, item.review_state, item.review_revision, item.reviewed_at,
    to_char(item.sort_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_sort_at,
    ${captureMonthSql} AS cursor_period,
    ${captureTimeSql} AS cursor_capture,
    item.metadata, original.sha256, original.mime, original.size_bytes,
    processing.status AS processing_status, ${favoriteSql()} AS favorite, item.trashed_at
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
  folderId?: string,
  unorganized?: boolean,
) {
  const filter = {
    library:
      albumId || folderId ? 'item.trashed_at IS NULL' : libraryVisibility,
    favorites: `item.trashed_at IS NULL AND ${favoriteSql()}`,
    archive: "item.trashed_at IS NULL AND item.metadata->>'archived' = 'true'",
    trash: 'item.trashed_at IS NOT NULL',
  }[view];
  const [album]: { rules: MediaSearch | null; folder_id: string | null }[] =
    albumId
      ? await db.query(
          'SELECT rules,folder_id FROM albums WHERE owner_id = $1 AND id = $2',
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
    if (currentFamily()?.role === 'reader' && album.folder_id)
      conditions.push(
        `family_scope.media_in_root(item.id,family_scope.root(${bind(album.folder_id)}::uuid))`,
      );
  } else if (albumId) {
    conditions.push(`EXISTS (
      SELECT 1 FROM album_media member WHERE member.album_id = ${bind(albumId)}
        AND member.owner_id = item.owner_id AND member.media_id = item.id
    )`);
  }
  if (folderId)
    conditions.push(`EXISTS (
      SELECT 1 FROM family_folder_media reference WHERE reference.owner_id = item.owner_id
        AND reference.media_id = item.id AND reference.folder_id = ${bind(folderId)}
    )`);
  if (unorganized)
    conditions.push(`NOT EXISTS (SELECT 1 FROM family_folder_media reference WHERE reference.owner_id = item.owner_id AND reference.media_id = item.id)
      AND NOT EXISTS (SELECT 1 FROM album_media link JOIN albums album ON album.owner_id = link.owner_id AND album.id = link.album_id
        WHERE link.owner_id = item.owner_id AND link.media_id = item.id AND album.folder_id IS NOT NULL)`);
  if (excludeAlbumId && currentFamily()?.role === 'reader')
    conditions.push(`family_scope.media_in_root(item.id,family_scope.root((
      SELECT folder_id FROM albums WHERE owner_id = item.owner_id AND id = ${bind(excludeAlbumId)}
    )))`);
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
    `${select()} AND ${conditions.join(' AND ')}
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
  const rows: CatalogRow[] = await db.query(`${select()} AND item.id = $2`, [
    ownerId,
    id,
  ]);
  const item = rows[0];
  if (!item)
    throw new HttpError(404, 'MEDIA_NOT_FOUND', 'No se encontró el archivo.');
  return item;
}

export function mediaDetail(item: CatalogRow): MediaItem {
  const { capturedAt, orientation, camera, video } = item.metadata;
  return {
    ...publicMedia(item),
    captureOffsetMinutes: capturedAt?.offsetMinutes ?? null,
    orientation,
    technical: {
      iso: camera?.iso ?? null,
      exposureSeconds: camera?.exposureSeconds ?? null,
      aperture: camera?.aperture ?? null,
      codec: video?.codec ?? null,
    },
  };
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

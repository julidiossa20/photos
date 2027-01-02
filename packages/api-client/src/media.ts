import type {
  DerivativeScan,
  FileIntegrity,
  MediaCursor,
  MediaDerivative,
  MediaItem,
  MediaMaintenance,
  MediaManagement,
  MediaOrganization,
  MediaPage,
  MediaSearch,
  MediaStreamKind,
  MediaStreamLink,
  MediaTag,
  MediaTagPage,
  MediaTimeline,
  MediaTimelineScope,
  MediaUpdate,
  MediaView,
  MetadataBatch,
  MetadataBatchResult,
  MetadataReview,
  PhotoGroupInput,
  PhotoGroupPage,
  PhotoMatches,
  Playback,
  Presentation,
  PresentationAllMatches,
  PresentationEntry,
  PresentationMatch,
  PresentationMatchPage,
  PresentationMatchQuery,
  ReviewResult,
  ReviewSummary,
  ReviewUpdate,
  StorageOverview,
  TagRemovalPreview,
} from '@photos/shared';
import type { createSession } from './session.js';
import { retryWhileBusy, type UploadProgress } from './upload.js';
export function mediaClient({
  authenticated,
  authenticatedUpload,
  baseUrl,
  contextualUrl,
}: ReturnType<typeof createSession>) {
  return {
    memories: (signal: AbortSignal) =>
      authenticated<Playback>('/media/memories', {}, signal),
    candidates: (config: Presentation, signal: AbortSignal) =>
      authenticated<string[]>(
        '/media/presentations/candidates',
        { method: 'POST', body: JSON.stringify(config) },
        signal,
      ),
    presentations: (signal: AbortSignal) =>
      authenticated<PresentationEntry[]>('/media/presentations', {}, signal),
    presentationMatches: (query: PresentationMatchQuery, signal: AbortSignal) =>
      authenticated<PresentationMatchPage>(
        '/media/presentations/matches',
        { method: 'POST', body: JSON.stringify(query) },
        signal,
      ),
    allPresentationMatches: (
      query: Omit<PresentationMatchQuery, 'offset' | 'limit'>,
      signal?: AbortSignal,
    ) =>
      authenticated<PresentationAllMatches>(
        '/media/presentations/matches/all',
        { method: 'POST', body: JSON.stringify(query) },
        signal,
      ),
    sortPresentationPhotos: (
      query: { ids: string[]; order: Presentation['order']; seed?: string },
      signal?: AbortSignal,
    ) =>
      authenticated<{ items: PresentationMatch[] }>(
        '/media/presentations/sort',
        { method: 'POST', body: JSON.stringify(query) },
        signal,
      ),
    savePresentation: (
      config: Presentation,
      confirm: boolean,
      remove = false,
    ) =>
      authenticated<void>('/media/presentations', {
        method: 'POST',
        body: JSON.stringify({ config, confirm, remove }),
      }),
    memoryImage: (
      show: string,
      id: string,
      signal: AbortSignal,
      size: 'preview' | 'thumbnail' = 'preview',
      deadline?: number,
    ) =>
      authenticated<Blob>(
        `/media/memories/${encodeURIComponent(show)}/${encodeURIComponent(id)}?size=${size}`,
        {},
        signal,
        deadline,
        (response) => response.blob(),
      ),
    reviewSuggestion: (category: string, signature: string) =>
      authenticated<void>('/media/suggestions/review', {
        method: 'POST',
        body: JSON.stringify({ category, signature }),
      }),
    suggestions: (signal: AbortSignal, category: string, offset: number) =>
      authenticated<{
        counts: Record<string, number>;
        measured: number;
        photos: number;
        delayed: number;
        groups: {
          signature: string;
          members: {
            id: string;
            name: string | null;
            total: number;
            photo: boolean;
            postponed: boolean | null;

            blurry: boolean | null;
            focus: number | null;
            exposure: number | null;
            pixels: number | null;
            bytes: number;
            taken: string | null;
            width: string | null;
            height: string | null;
            screenshot: boolean;
            meme: boolean;
          }[];
        }[];
      }>(
        `/media/suggestions?category=${category}&offset=${offset}`,
        {},
        signal,
      ),
    listMedia(
      cursor?: MediaCursor,
      signal?: AbortSignal,
      view: MediaView = 'library',
      albumId?: string,
      search: MediaSearch = {},
      excludeAlbumId?: string,
      timeline?: MediaTimelineScope,
      options?: {
        only?: string[];
        limit?: number;
        importId?: string;
        folderId?: string;
        unorganized?: boolean;
      },
    ) {
      const query = new URLSearchParams({
        limit: String(options?.limit ?? 24),
      });
      if (options?.only) query.set('only', options.only.join(','));
      if (view !== 'library') query.set('view', view);
      if (albumId) query.set('album', albumId);
      if (excludeAlbumId) query.set('excludeAlbum', excludeAlbumId);
      if (timeline) query.set('timeline', timeline);
      if (options?.unorganized) query.set('unorganized', '1');
      if (options?.folderId) query.set('folder', options.folderId);
      if (options?.importId) query.set('import', options.importId);
      for (const [field, value] of Object.entries(search)) {
        if (value !== undefined) query.set(field, String(value));
      }
      if (cursor) {
        query.set('sortAt', cursor.sortAt);
        query.set('cursorId', cursor.id);
        if (cursor.period) query.set('cursorPeriod', cursor.period);
        if (cursor.captureTime !== undefined)
          query.set('cursorCapture', cursor.captureTime);
      }
      return authenticated<MediaPage>(`/media?${query}`, {}, signal);
    },
    mediaTimeline: (signal?: AbortSignal) =>
      authenticated<MediaTimeline>('/media/timeline', {}, signal),
    reviewSummary: (signal?: AbortSignal) =>
      authenticated<ReviewSummary>('/media/review/summary', {}, signal),
    nextReview: (after?: string) =>
      authenticated<{ id: string | null }>(
        `/media/review/next${after ? `?after=${encodeURIComponent(after)}` : ''}`,
        {},
      ),
    saveReviewPosition: (id: string) =>
      authenticated<void>('/media/review/resume', {
        method: 'PATCH',
        body: JSON.stringify({ id }),
      }),
    updateReview: (update: ReviewUpdate) =>
      authenticated<ReviewResult>('/media/review/status', {
        method: 'POST',
        body: JSON.stringify(update),
      }),
    listTags: (q = '', offset = 0, signal?: AbortSignal) =>
      authenticated<MediaTagPage>(
        `/media/tags?${new URLSearchParams({ q, offset: String(offset) })}`,
        {},
        signal,
      ),
    saveTag: (name: string, id?: string) =>
      authenticated<MediaTag>(
        id ? `/media/tags/${encodeURIComponent(id)}` : '/media/tags',
        {
          method: id ? 'PATCH' : 'POST',
          body: JSON.stringify({ name }),
        },
      ),
    previewTagRemoval: (id: string, signal?: AbortSignal) =>
      authenticated<TagRemovalPreview>(
        `/media/tags/${encodeURIComponent(id)}/removal`,
        {},
        signal,
      ),
    removeTag: (id: string, confirmation: string) =>
      authenticated<void>(
        `/media/tags/${encodeURIComponent(id)}/remove`,
        {
          method: 'POST',
          body: JSON.stringify({ confirmation }),
        },
        undefined,
        60_000,
      ),
    mediaReferences: (id: string, signal?: AbortSignal) =>
      authenticated<
        {
          id: string;
          kind: 'folder' | 'album';
          path: { id: string; name: string }[];
          smart: boolean;
          canRemove: boolean;
        }[]
      >(`/media/${encodeURIComponent(id)}/references`, {}, signal),
    mediaOrigin: (id: string, signal?: AbortSignal) =>
      authenticated<{
        importedAt: string | null;
        sources: {
          id: string;
          originalName: string | null;
          relativePath: string | null;
          importedAt: string | null;
          captureSource: string | null;
          actor: string | null;
          approver: string | null;
          approvedAt: string | null;
          mime: string | null;
          sha256: string | null;
          method: string;
          importId: string | null;
        }[];
      }>(`/media/${encodeURIComponent(id)}/origin`, {}, signal),
    setFolderReference: (
      id: string,
      folder: string,
      action: 'add' | 'remove',
      signal?: AbortSignal,
    ) =>
      authenticated<void>(
        `/media/${encodeURIComponent(id)}/folder-reference`,
        {
          method: 'POST',
          body: JSON.stringify({ folder, action }),
        },
        signal,
      ),
    mediaActivity: (id: string, offset: number, signal?: AbortSignal) =>
      authenticated<{
        items: {
          id: string;
          at: string;
          actor: string | null;
          action: string;
          fields: string[];
          changes: Record<string, { before: unknown; after: unknown }> | null;
        }[];
        next: number | null;
      }>(
        `/media/${encodeURIComponent(id)}/activity?offset=${offset}`,
        {},
        signal,
      ),
    mediaAccess: (id: string, signal?: AbortSignal) =>
      authenticated<
        {
          id: string;
          name: string;
          administrator: boolean;
          visible: boolean;
          hidden: boolean;
          pending: boolean;
          folders: { id: string; name: string; level: 'view' | 'organize' }[];
        }[]
      >(`/media/${encodeURIComponent(id)}/access`, {}, signal),
    editingTags: (id: string, signal: AbortSignal) =>
      authenticated<{ tags: Omit<MediaTag, 'count'>[] }>(
        `/media/${encodeURIComponent(id)}/metadata?edit=1`,
        {},
        signal,
      ),
    mediaOrganization: (id: string, signal?: AbortSignal) =>
      authenticated<MediaOrganization>(
        `/media/${encodeURIComponent(id)}/metadata`,
        {},
        signal,
      ),
    reviewMetadata: (ids: string[]) =>
      authenticated<MetadataReview>('/media/metadata/review', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      }),
    applyMetadataBatch: (batch: MetadataBatch) =>
      authenticated<MetadataBatchResult>(
        '/media/metadata/batch',
        { method: 'POST', body: JSON.stringify(batch) },
        undefined,
        60_000,
      ),
    getMedia: (id: string, signal?: AbortSignal) =>
      authenticated<MediaItem>(`/media/${encodeURIComponent(id)}`, {}, signal),
    getSimilarPhotos: (id: string, signal?: AbortSignal) =>
      authenticated<PhotoMatches>(
        `/media/${encodeURIComponent(id)}/similar`,
        {},
        signal,
      ),
    listPhotoGroups: (cursor?: string, signal?: AbortSignal) =>
      authenticated<PhotoGroupPage>(
        cursor
          ? `/media/photo-groups?cursor=${encodeURIComponent(cursor)}`
          : '/media/photo-groups',
        {},
        signal,
      ),
    createPhotoGroup: (data: PhotoGroupInput) =>
      authenticated<void>('/media/photo-groups', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    changePhotoRepresentative: (id: string, representativeId: string) =>
      authenticated<void>(`/media/photo-groups/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ representativeId }),
      }),
    removePhotoGroup: (id: string) =>
      authenticated<void>(
        `/media/photo-groups/${encodeURIComponent(id)}/remove`,
        {
          method: 'POST',
          body: JSON.stringify({ confirm: id }),
        },
      ),
    editMedia: (id: string, changes: MediaUpdate, signal?: AbortSignal) =>
      authenticated<MediaItem>(
        `/media/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(changes),
        },
        signal,
      ),
    mediaManagement: (signal?: AbortSignal) =>
      authenticated<MediaManagement>('/media/management', {}, signal),
    storageOverview: (signal?: AbortSignal) =>
      authenticated<StorageOverview>('/media/storage', {}, signal),
    mediaMaintenance: (signal?: AbortSignal) =>
      authenticated<MediaMaintenance>('/media/maintenance', {}, signal),
    retryFailedMedia: (ids?: string[], signal?: AbortSignal) =>
      authenticated<{ count: number }>(
        '/media/maintenance/retry',
        { method: 'POST', body: JSON.stringify(ids ? { ids } : {}) },
        signal,
      ),
    scanDerivatives: (after?: string, signal?: AbortSignal) =>
      authenticated<DerivativeScan>(
        '/media/maintenance/scan',
        { method: 'POST', body: JSON.stringify(after ? { after } : {}) },
        signal,
        60_000,
      ),
    verifyOriginal: (id: string, signal?: AbortSignal) =>
      authenticated<{ status: FileIntegrity }>(
        `/media/${encodeURIComponent(id)}/integrity`,
        { method: 'POST' },
        signal,
        180_000,
      ),
    retryMedia: (id: string, signal?: AbortSignal) =>
      authenticated<void>(
        `/media/${encodeURIComponent(id)}/retry`,
        { method: 'POST' },
        signal,
      ),
    removeMediaFromCatalog: (id: string, signal?: AbortSignal) =>
      authenticated<void>(
        `/media/${encodeURIComponent(id)}/purge`,
        {
          method: 'POST',
          body: JSON.stringify({ confirm: id }),
        },
        signal,
      ),
    mediaUrl: (id: string, variant: 'original' | MediaDerivative) =>
      contextualUrl(
        `/media/${encodeURIComponent(id)}/${variant === 'original' ? variant : `derivatives/${variant}`}`,
      ),
    /** Short-lived URL a media element can play without the session header. */
    async streamLink(id: string, kind: MediaStreamKind, signal?: AbortSignal) {
      const link = await authenticated<MediaStreamLink>(
        `/media/${encodeURIComponent(id)}/derivatives/${kind}/link`,
        {},
        signal,
      );
      return {
        url: baseUrl.replace(/\/+$/, '') + link.path,
        expiresAt: Date.parse(link.expiresAt),
      };
    },
    async getDerivative(
      id: string,
      kind: MediaDerivative,
      signal?: AbortSignal,
      deadline?: number,
    ) {
      return authenticated<Blob>(
        `/media/${encodeURIComponent(id)}/derivatives/${kind}`,
        {},
        signal,
        deadline,
        (response) => response.blob(),
      );
    },
    /** With `onProgress` the upload reports transferred bytes (XMLHttpRequest). */
    uploadFile: (
      file: File,
      uploadId: string,
      signal?: AbortSignal,
      folders: string[] = [],
      onProgress?: UploadProgress,
    ) => {
      type Uploaded =
        | { id: string; snapshotPending: boolean }
        | { pending: true };
      const path =
        '/media/upload' +
        (folders.length
          ? `?${new URLSearchParams(folders.map((id) => ['folder', id]))}`
          : '');
      const headers = {
        'Content-Type': 'application/octet-stream',
        'X-Photos-Filename': encodeURIComponent(file.name),
        'X-Photos-Upload-Id': uploadId,
        'X-Photos-Size': String(file.size),
      };
      return onProgress
        ? authenticatedUpload<Uploaded>(path, file, headers, signal, onProgress)
        : retryWhileBusy(
            () =>
              authenticated<Uploaded>(
                path,
                { method: 'POST', body: file, headers },
                signal,
                310_000,
              ),
            signal,
          );
    },
  };
}

import type {
  TakeoutDestinations,
  TakeoutEntries,
  TakeoutInbox,
  TakeoutJob,
  TakeoutPreview,
} from '@photos/shared';
import type { createSession } from './session.js';
export function importsClient({
  authenticated,
}: ReturnType<typeof createSession>) {
  return {
    takeoutJob: (id: string, signal?: AbortSignal) =>
      authenticated<TakeoutJob>(
        `/takeout/history/${encodeURIComponent(id)}`,
        {},
        signal,
      ),
    takeoutInbox: (signal?: AbortSignal) =>
      authenticated<TakeoutInbox>('/takeout', {}, signal),
    takeoutHistory: (offset: number) =>
      authenticated<{ items: TakeoutJob[]; nextOffset: number | null }>(
        `/takeout/history?offset=${offset}`,
        {},
      ),
    uploadTakeoutFolder: (
      body: FormData,
      signal?: AbortSignal,
      batch?: { id?: string; more: boolean },
    ) =>
      authenticated<{ id: string; preview: TakeoutPreview }>(
        '/takeout/folder',
        {
          method: 'POST',
          body,
          headers: {
            ...(batch?.id ? { 'x-photos-folder-id': batch.id } : {}),
            ...(batch?.more ? { 'x-photos-folder-more': '1' } : {}),
          },
        },
        signal,
        310_000,
      ),
    confirmTakeoutFolder: (id: string, options: TakeoutDestinations) =>
      authenticated<{ id: string }>(
        `/takeout/folder/${encodeURIComponent(id)}/confirm`,
        { method: 'POST', body: JSON.stringify(options) },
        undefined,
        310_000,
      ),
    prepareTakeoutArchives: (
      parts: { name: string; size: number; folder?: true }[],
    ) =>
      authenticated<{ id: string }>('/takeout/archive/prepare', {
        method: 'POST',
        body: JSON.stringify({ parts }),
      }),
    takeoutReceipts: (id: string, part: number, signal?: AbortSignal) =>
      authenticated<{ chunks: string[]; received: boolean }>(
        `/takeout/archive/${encodeURIComponent(id)}/parts/${part}`,
        {},
        signal,
      ),
    sendTakeoutChunk: (
      id: string,
      part: number,
      offset: number,
      body: Blob,
      digest: string,
      signal: AbortSignal,
    ) =>
      authenticated<void>(
        `/takeout/archive/${encodeURIComponent(id)}/parts/${part}?offset=${offset}`,
        {
          method: 'PUT',
          body,
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Photos-SHA256': digest,
          },
        },
        signal,
        310_000,
      ),
    uploadTakeoutArchivePart: (id: string, part: number, body: FormData) =>
      authenticated<void>(
        `/takeout/archive/${encodeURIComponent(id)}/parts/${part}`,
        { method: 'POST', body },
        undefined,
        310_000,
      ),
    discardTakeoutArchives: (id: string) =>
      authenticated<void>(
        `/takeout/archive/${encodeURIComponent(id)}/discard`,
        { method: 'POST' },
      ),
    queueArchiveAnalysis: (id: string, signal: AbortSignal) =>
      authenticated<{ id: string }>(
        `/takeout/archive/${encodeURIComponent(id)}/analyze`,
        { method: 'POST', headers: { Prefer: 'respond-async' } },
        signal,
      ),
    archiveAnalysis: (id: string, _signal: AbortSignal) =>
      authenticated<{
        phase: 'uploading' | 'queued' | 'checking' | 'ready' | 'failed';
        preview: TakeoutPreview | null;
      }>(`/takeout/archive/${encodeURIComponent(id)}/analyze`, {}),
    analyzeTakeoutArchives: (id: string) =>
      authenticated<TakeoutPreview>(
        `/takeout/archive/${encodeURIComponent(id)}/analyze`,
        { method: 'POST' },
        undefined,
        310_000,
      ),
    confirmTakeoutArchives: (id: string, options: TakeoutDestinations) =>
      authenticated<{ id: string }>(
        `/takeout/archive/${encodeURIComponent(id)}/confirm`,
        { method: 'POST', body: JSON.stringify(options) },
        undefined,
        310_000,
      ),
    previewTakeout: (sources: string[], signal?: AbortSignal) =>
      authenticated<TakeoutPreview>(
        '/takeout/preview',
        { method: 'POST', body: JSON.stringify({ sources }) },
        signal,
        60_000,
      ),
    startTakeout: (
      sources: string[],
      options?: TakeoutDestinations & { revision?: string },
      signal?: AbortSignal,
    ) =>
      authenticated<{ id: string }>(
        '/takeout/start',
        {
          method: 'POST',
          body: JSON.stringify({ sources, ...options }),
        },
        signal,
      ),
    takeoutEntries: (id: string, offset = 0, signal?: AbortSignal) =>
      authenticated<TakeoutEntries>(
        `/takeout/${encodeURIComponent(id)}/entries?offset=${offset}`,
        {},
        signal,
      ),
    retryTakeout: (id: string, signal?: AbortSignal) =>
      authenticated<{ id: string }>(
        `/takeout/${encodeURIComponent(id)}/retry`,
        { method: 'POST' },
        signal,
      ),
    cancelTakeout: (id: string, signal?: AbortSignal) =>
      authenticated<void>(
        `/takeout/${encodeURIComponent(id)}/cancel`,
        { method: 'POST' },
        signal,
      ),
  };
}

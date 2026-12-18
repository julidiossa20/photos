import {
  type MediaPage,
  type MediaSearch,
  type MediaTimelineScope,
  type MediaView,
  reviewLimit,
} from '@photos/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../../../services/api';

export function useMediaCatalog(
  view: MediaView,
  albumId: string | undefined,
  search: MediaSearch,
  excludeAlbumId?: string,
  timeline?: MediaTimelineScope,
  enabled = true,
  importId?: string,
  folderId?: string,
  unorganized?: boolean,
) {
  const [page, setPage] = useState<MediaPage>();
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const request = useRef<AbortController | null>(null);
  const paginating = useRef(false);
  const [revalidationError, setRevalidationError] = useState('');
  const reloading = useRef(false);

  const load = useCallback(() => {
    if (!enabled) return;
    request.current?.abort();
    const active = new AbortController();
    request.current = active;
    paginating.current = false;
    reloading.current = false;
    setPage(undefined);
    setError('');
    setRevalidationError('');
    setLoadingMore(false);
    const pendingRequest =
      importId || folderId || unorganized
        ? api.listMedia(
            undefined,
            active.signal,
            view,
            albumId,
            search,
            excludeAlbumId,
            timeline,
            { importId, folderId, unorganized },
          )
        : api.listMedia(
            undefined,
            active.signal,
            view,
            albumId,
            search,
            excludeAlbumId,
            timeline,
          );
    void pendingRequest
      .then((result) => {
        if (!active.signal.aborted) setPage(result);
      })
      .catch((failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      });
  }, [
    view,
    albumId,
    search,
    excludeAlbumId,
    timeline,
    enabled,
    importId,
    folderId,
    unorganized,
  ]);

  useEffect(() => {
    load();
    return () => request.current?.abort();
  }, [load]);

  function refresh() {
    load();
  }

  async function revalidate() {
    if (!page || !request.current) return;
    request.current.abort();
    const active = new AbortController();
    request.current = active;
    reloading.current = true;
    paginating.current = false;
    setLoadingMore(false);
    setRevalidationError('');
    const items = new Map<string, MediaPage['items'][number]>();
    let cursor: MediaPage['nextCursor'] = null;
    try {
      do {
        const updated = await api.listMedia(
          cursor ?? undefined,
          active.signal,
          view,
          albumId,
          search,
          excludeAlbumId,
          timeline,
          importId || folderId || unorganized
            ? {
                limit: Math.min(
                  reviewLimit,
                  Math.max(24, page.items.length - items.size),
                ),
                importId,
                folderId,
                unorganized,
              }
            : {
                limit: Math.min(
                  reviewLimit,
                  Math.max(24, page.items.length - items.size),
                ),
              },
        );
        if (active.signal.aborted) return;
        for (const item of updated.items)
          if (!items.has(item.id)) items.set(item.id, item);
        cursor = updated.nextCursor;
      } while (cursor && items.size < page.items.length);
      setPage({ items: [...items.values()], nextCursor: cursor });
    } catch (failure) {
      if (!active.signal.aborted) setRevalidationError(errorMessage(failure));
    } finally {
      if (!active.signal.aborted) reloading.current = false;
    }
  }

  async function loadMore() {
    const active = request.current;
    if (!active || !page?.nextCursor || paginating.current || reloading.current)
      return;
    paginating.current = true;
    setLoadingMore(true);
    setError('');
    try {
      const next =
        importId || folderId || unorganized
          ? await api.listMedia(
              page.nextCursor,
              active.signal,
              view,
              albumId,
              search,
              excludeAlbumId,
              timeline,
              { importId, folderId, unorganized },
            )
          : await api.listMedia(
              page.nextCursor,
              active.signal,
              view,
              albumId,
              search,
              excludeAlbumId,
              timeline,
            );
      if (!active.signal.aborted) {
        setPage({
          items: [
            ...new Map(
              [...page.items, ...next.items].map((item) => [item.id, item]),
            ).values(),
          ],
          nextCursor: next.nextCursor,
        });
      }
    } catch (failure) {
      if (!active.signal.aborted) setError(errorMessage(failure));
    } finally {
      if (!active.signal.aborted) {
        paginating.current = false;
        setLoadingMore(false);
      }
    }
  }

  return {
    page,
    error,
    loadingMore,
    refresh,
    loadMore,
    revalidate,
    revalidationError,
  };
}

import type {
  MediaPage,
  MediaSearch,
  MediaTimelineScope,
  MediaView,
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
) {
  const [page, setPage] = useState<MediaPage>();
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const request = useRef<AbortController | null>(null);
  const paginating = useRef(false);

  const load = useCallback(() => {
    if (!enabled) return;
    request.current?.abort();
    const active = new AbortController();
    request.current = active;
    paginating.current = false;
    setPage(undefined);
    setError('');
    setLoadingMore(false);
    void api
      .listMedia(
        undefined,
        active.signal,
        view,
        albumId,
        search,
        excludeAlbumId,
        timeline,
      )
      .then((result) => {
        if (!active.signal.aborted) setPage(result);
      })
      .catch((failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      });
  }, [view, albumId, search, excludeAlbumId, timeline, enabled]);

  useEffect(() => {
    load();
    return () => request.current?.abort();
  }, [load]);

  function refresh() {
    load();
  }

  async function revalidate(ids: string[]) {
    if (!ids.length || !request.current) return [];
    request.current.abort();
    const active = new AbortController();
    request.current = active;
    paginating.current = false;
    setLoadingMore(false);
    const updated = await api.listMedia(
      undefined,
      active.signal,
      view,
      albumId,
      search,
      excludeAlbumId,
      timeline,
      { only: ids, limit: ids.length },
    );
    if (active.signal.aborted) return [];
    const affected = new Set(ids);
    const remaining = new Map(updated.items.map((item) => [item.id, item]));
    setPage(
      (previous) =>
        previous && {
          ...previous,
          items: previous.items.flatMap((item) =>
            affected.has(item.id)
              ? remaining.has(item.id)
                ? [remaining.get(item.id) ?? item]
                : []
              : [item],
          ),
        },
    );
    return updated.items;
  }

  async function loadMore() {
    const active = request.current;
    if (!active || !page?.nextCursor || paginating.current) return;
    paginating.current = true;
    setLoadingMore(true);
    setError('');
    try {
      const next = await api.listMedia(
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

  return { page, error, loadingMore, refresh, loadMore, revalidate };
}

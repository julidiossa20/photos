import type { MediaPage } from '@photos/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../../../services/api';

export function useMediaCatalog() {
  const [page, setPage] = useState<MediaPage>();
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const request = useRef<AbortController | null>(null);
  const paginating = useRef(false);

  const load = useCallback(() => {
    request.current?.abort();
    const active = new AbortController();
    request.current = active;
    void api
      .listMedia(undefined, active.signal)
      .then((result) => {
        if (!active.signal.aborted) setPage(result);
      })
      .catch((failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      });
  }, []);

  useEffect(() => {
    load();
    return () => request.current?.abort();
  }, [load]);

  function refresh() {
    paginating.current = false;
    setPage(undefined);
    setError('');
    setLoadingMore(false);
    load();
  }

  async function loadMore() {
    const active = request.current;
    if (!active || !page?.nextCursor || paginating.current) return;
    paginating.current = true;
    setLoadingMore(true);
    setError('');
    try {
      const next = await api.listMedia(page.nextCursor, active.signal);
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

  return { page, error, loadingMore, refresh, loadMore };
}

import type {
  DocumentItem,
  DocumentPage,
  DocumentPeriods,
} from '@photos/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, message } from '../../../api';

type Loaded = {
  query: string;
  items: DocumentPage['items'];
  nextOffset: number | null;
  nextCursor: string | null;
};

const periodCache = new Map<string, DocumentPeriods>();
const cacheLimit = 20;

function cachePeriods(key: string, value: DocumentPeriods) {
  periodCache.delete(key);
  periodCache.set(key, value);
  if (periodCache.size > cacheLimit)
    periodCache.delete(periodCache.keys().next().value as string);
}

/**
 * Loads one catalog page and, for the chronological order, keeps appending
 * cursor pages. Periods come from the backend so counts respect filters and
 * permissions without downloading the whole library.
 */
export function useDocumentCatalog({
  query,
  periodsQuery,
  revision,
  enabled,
}: {
  query: string;
  periodsQuery: string | null;
  revision: number;
  enabled: boolean;
}) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [periods, setPeriods] = useState<DocumentPeriods>();
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const more = useRef<AbortController>(undefined);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Revision reloads the same query after a mutation.
  useEffect(() => {
    more.current?.abort();
    setLoaded(undefined);
    setLoadingMore(false);
    setError('');
    if (!enabled) return;
    const controller = new AbortController();
    void api.documents<DocumentPage>(`?${query}`, {}, controller.signal).then(
      (page) => {
        if (controller.signal.aborted) return;
        setLoaded({
          query,
          items: page.items,
          nextOffset: page.nextOffset,
          nextCursor: page.nextCursor ?? null,
        });
      },
      (failure) => {
        if (!controller.signal.aborted) setError(message(failure));
      },
    );
    return () => controller.abort();
  }, [query, revision, enabled]);
  useEffect(() => {
    if (periodsQuery === null) {
      setPeriods(undefined);
      return;
    }
    const key = `${periodsQuery}#${revision}`;
    const cached = periodCache.get(key);
    if (cached) {
      setPeriods(cached);
      return;
    }
    setPeriods(undefined);
    const controller = new AbortController();
    void api
      .documents<DocumentPeriods>(
        `/periods?${periodsQuery}`,
        {},
        controller.signal,
      )
      .then(
        (value) => {
          if (controller.signal.aborted) return;
          const safe = {
            months: Array.isArray(value?.months) ? value.months : [],
            undated: Number(value?.undated) || 0,
          };
          cachePeriods(key, safe);
          setPeriods(safe);
        },
        (failure) => {
          if (!controller.signal.aborted) setError(message(failure));
        },
      );
    return () => controller.abort();
  }, [periodsQuery, revision]);
  useEffect(() => () => more.current?.abort(), []);
  const cursor = loaded?.nextCursor ?? null;
  const loadMore = useCallback(async () => {
    if (!cursor || more.current) return;
    const controller = new AbortController();
    more.current = controller;
    setLoadingMore(true);
    const next = new URLSearchParams(query);
    next.delete('from');
    next.set('cursor', cursor);
    try {
      const page = await api.documents<DocumentPage>(
        `?${next}`,
        {},
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setLoaded((current) => {
        if (!current) return current;
        const known = new Set(current.items.map((item) => item.id));
        return {
          ...current,
          items: [
            ...current.items,
            ...page.items.filter((item) => !known.has(item.id)),
          ],
          nextCursor: page.nextCursor ?? null,
        };
      });
    } catch (failure) {
      if (!controller.signal.aborted) setError(message(failure));
    } finally {
      if (more.current === controller) {
        more.current = undefined;
        setLoadingMore(false);
      }
    }
  }, [cursor, query]);
  // Local edits such as a favorite keep the loaded pages and the scroll position.
  const update = useCallback((id: string, patch: Partial<DocumentItem>) => {
    setLoaded(
      (current) =>
        current && {
          ...current,
          items: current.items.map((item) =>
            item.id === id ? { ...item, ...patch } : item,
          ),
        },
    );
  }, []);
  return {
    loadedQuery: loaded?.query,
    update,
    items: loaded?.items,
    nextOffset: loaded?.nextOffset ?? null,
    hasMore: Boolean(cursor),
    loadMore,
    loadingMore,
    periods,
    error,
  };
}

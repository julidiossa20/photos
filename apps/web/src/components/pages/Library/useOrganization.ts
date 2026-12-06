import type { OrganizationPage, OrganizationSort } from '@photos/shared';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';

export function useOrganization({
  folderId,
  query,
  kind,
  sort,
}: {
  folderId?: string;
  query?: string;
  kind?: 'folder';
  sort?: OrganizationSort;
}) {
  const [requestPage, setRequestPage] = useState({ offset: 0 });
  const [page, setPage] = useState<OrganizationPage>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const request = new AbortController();
    const { offset } = requestPage;
    void api
      .listOrganization(
        {
          folderId: query ? undefined : folderId,
          q: query || undefined,
          offset,
          sort,
          kind,
        },
        request.signal,
      )
      .then((result) => {
        if (request.signal.aborted) return;
        setPage((previous) => {
          if (!offset) return result;
          const items = new Map(
            [...(previous?.items ?? []), ...result.items].map((item) => [
              `${item.kind}:${item.id}`,
              item,
            ]),
          );
          return { ...result, items: [...items.values()] };
        });
        setLoading(false);
      })
      .catch((failure) => {
        if (request.signal.aborted) return;
        setError(errorMessage(failure));
        setLoading(false);
      });
    return () => request.abort();
  }, [folderId, query, kind, sort, requestPage]);

  return {
    page,
    error,
    loading,
    loadMore() {
      if (loading || page?.nextOffset == null) return;
      setError('');
      setLoading(true);
      setRequestPage({ offset: page.nextOffset });
    },
    retry() {
      setError('');
      setLoading(true);
      setRequestPage((current) => ({ ...current }));
    },
    refresh() {
      setPage(undefined);
      setError('');
      setLoading(true);
      setRequestPage({ offset: 0 });
    },
  };
}

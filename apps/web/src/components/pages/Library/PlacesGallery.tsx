import { EmptyState } from '@photos/ui/EmptyState';
import type { MediaPage, MediaSearch } from '@photos/shared';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Icon } from '../../core/Icon';
import { MediaImage } from './MediaImage';
import styles from './PlacesPage.module.css';

export function PlacesGallery({
  area,
  filters,
  returnTo,
}: {
  area: string;
  filters: MediaSearch;
  returnTo: string;
}) {
  const [response, setPage] = useState<{ attempt: number; value: MediaPage }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const page = response?.attempt === retry ? response.value : undefined;
  const active = useRef<AbortController>(undefined);
  useEffect(() => {
    const request = new AbortController();
    active.current = request;
    void api
      .listMedia(undefined, request.signal, 'library', undefined, {
        ...filters,
        area,
      })
      .then(
        (data) => {
          if (!request.signal.aborted) setPage({ attempt: retry, value: data });
        },
        (failure) => {
          if (!request.signal.aborted) setError(errorMessage(failure));
        },
      );
    return () => request.abort();
  }, [area, filters, retry]);

  async function more() {
    const signal = active.current?.signal;
    if (!page?.nextCursor || !signal || signal.aborted) return;
    setBusy(true);
    setError('');
    try {
      const next = await api.listMedia(
        page.nextCursor,
        signal,
        'library',
        undefined,
        { ...filters, area },
      );
      if (!signal.aborted)
        setPage({
          attempt: retry,
          value: {
            items: [...page.items, ...next.items],
            nextCursor: next.nextCursor,
          },
        });
    } catch (failure) {
      if (!signal.aborted) setError(errorMessage(failure));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  const search = `?${new URLSearchParams(Object.entries({ ...filters, area, search: '1' }).map(([key, value]) => [key, String(value)]))}`;
  return (
    <div className={styles.results}>
      {error && (
        <Feedback error>
          {error}{' '}
          <Button
            variant="subtle"
            onClick={() => {
              setError('');
              setRetry(retry + 1);
            }}
          >
            Reintentar
          </Button>
        </Feedback>
      )}
      {!page && !error && <Feedback>Cargando recuerdos…</Feedback>}
      {page?.items.length === 0 && (
        <EmptyState title="No hay recuerdos con ubicación en esta zona." />
      )}
      {!!page?.items.length && (
        <>
          <ul className={styles.gallery}>
            {page.items.map(
              ({ id, title, originalName, kind, processingStatus }) => (
                <li key={id}>
                  <Link
                    to={`/library/${id}`}
                    state={{
                      galleryEntry: true,
                      placesReturn: returnTo,
                      search,
                      ids: page.items.map(({ id }) => id),
                    }}
                    aria-label={title ?? originalName}
                  >
                    {processingStatus === 'ready' ? (
                      <MediaImage id={id} kind="thumbnail" alt="" lazy />
                    ) : (
                      <Icon name={kind === 'video' ? 'play' : 'photos'} />
                    )}
                    {kind === 'video' && (
                      <span className={styles.video}>
                        <Icon name="play" />
                      </span>
                    )}
                  </Link>
                </li>
              ),
            )}
          </ul>
          <div className={styles.toolbar}>
            {page.nextCursor && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void more()}
              >
                Mostrar más
              </Button>
            )}
            <ButtonLink
              variant="subtle"
              to={`/library${search}`}
              state={{ placesArea: area }}
            >
              Abrir galería
            </ButtonLink>
          </div>
        </>
      )}
    </div>
  );
}

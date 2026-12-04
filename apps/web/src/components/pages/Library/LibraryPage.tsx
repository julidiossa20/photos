import {
  type Album,
  type MediaSearch,
  type MediaUpdate,
  type MediaView,
  mediaSearchSchema,
} from '@photos/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { android, api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Icon } from '../../core/Icon';
import { PageHeading } from '../../core/PageHeading';
import { AlbumMediaPicker } from './AlbumMediaPicker';
import styles from './LibraryPage.module.css';
import { groupByMonth, MediaGrid } from './MediaGrid';
import { MediaSearchForm } from './MediaSearchForm';
import { SelectionToolbar } from './SelectionToolbar';
import { useMediaCatalog } from './useMediaCatalog';

const titles: Record<MediaView, string> = {
  library: 'Fotografías',
  favorites: 'Favoritos',
  archive: 'Archivo',
  trash: 'Papelera',
};
const empty: Record<MediaView, [string, string?]> = {
  library: [
    'Tu biblioteca está vacía',
    'Añade fotografías y vídeos para empezar.',
  ],
  favorites: [
    'Tus favoritos aparecerán aquí',
    'Marca con un corazón las fotos y los vídeos que quieras encontrar fácilmente.',
  ],
  archive: ['El archivo está vacío'],
  trash: ['La papelera está vacía'],
};
const filterKeys = [
  'q',
  'kind',
  'from',
  'to',
  'camera',
  'device',
  'location',
] as const;

export function LibraryPage() {
  const [query] = useSearchParams();
  const albumId = query.get('album') || undefined;
  const requested = query.get('view');
  const view =
    requested === 'favorites' ||
    requested === 'archive' ||
    requested === 'trash'
      ? requested
      : 'library';
  const parsed = mediaSearchSchema.safeParse(
    Object.fromEntries(
      filterKeys.flatMap((key) => {
        const value = query.get(key);
        return value ? [[key, value]] : [];
      }),
    ),
  );
  const filters = parsed.success ? parsed.data : {};
  const key = JSON.stringify([view, albumId, filters]);
  return (
    <LibraryContent key={key} view={view} albumId={albumId} filters={filters} />
  );
}

function LibraryContent({
  view,
  albumId,
  filters,
}: {
  view: MediaView;
  albumId?: string;
  filters: MediaSearch;
}) {
  const [query, setQuery] = useSearchParams();
  const { state, search: locationSearch } = useLocation();
  const adding = Boolean(albumId && query.get('add') === '1');
  const searching = query.has('search');
  const [album, setAlbum] = useState<Album>();
  const [albumError, setAlbumError] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [selectionError, setSelectionError] = useState('');
  const [albumFeedback, setAlbumFeedback] = useState('');
  const filterKey = JSON.stringify(filters);
  // Keep the catalogue request stable when only unrelated state changes.
  const search = useMemo(
    () => JSON.parse(filterKey) as MediaSearch,
    [filterKey],
  );
  const { page, error, loadingMore, refresh, loadMore } = useMediaCatalog(
    view,
    albumId,
    search,
  );
  const more = useRef<HTMLDivElement>(null);
  const restored = useRef(false);

  useEffect(() => {
    if (!albumId) return;
    const request = new AbortController();
    void api
      .getAlbum(albumId, request.signal)
      .then((value) => {
        if (!request.signal.aborted) setAlbum(value);
      })
      .catch((failure) => {
        if (!request.signal.aborted) setAlbumError(errorMessage(failure));
      });
    return () => request.abort();
  }, [albumId]);

  useEffect(() => {
    const node = more.current;
    if (
      !node ||
      !page?.nextCursor ||
      error ||
      loadingMore ||
      typeof IntersectionObserver === 'undefined'
    )
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void loadMore();
      },
      { rootMargin: '280px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [error, loadMore, loadingMore, page?.nextCursor]);

  useEffect(() => {
    if (!page || restored.current || typeof state?.restoreId !== 'string')
      return;
    const tile = document.getElementById(`media-tile-${state.restoreId}`);
    if (!tile && page.nextCursor && !loadingMore && !error) {
      void loadMore();
      return;
    }
    if (!tile) return;
    const frame = requestAnimationFrame(() => {
      tile.focus({ preventScroll: true });
      if (typeof state.scroll === 'number' && state.scroll > 0)
        window.scrollTo(0, state.scroll);
      tile.scrollIntoView?.({ block: 'nearest' });
      restored.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [error, loadMore, loadingMore, page, state]);

  const groups = groupByMonth(page?.items ?? []);
  const ids = groups.flatMap(([, items]) => items.map((item) => item.id));
  const title = albumId
    ? (album?.name ?? 'Álbum')
    : searching
      ? 'Buscar'
      : titles[view];
  const message = searching
    ? [
        'No encontramos resultados',
        'Prueba con otros términos o modifica los filtros.',
      ]
    : albumId
      ? ['El álbum está vacío']
      : empty[view];

  function setFilters(value: MediaSearch) {
    setQuery(
      (existing) => {
        const updated = new URLSearchParams(existing);
        for (const key of filterKeys) {
          const filter = value[key];
          if (filter) updated.set(key, filter);
          else updated.delete(key);
        }
        return updated;
      },
      { replace: true },
    );
  }
  async function changeSelection(changes: MediaUpdate) {
    setBusy(true);
    setSelectionError('');
    const failed: string[] = [];
    for (const id of selected) {
      try {
        await api.editMedia(id, changes);
      } catch (problem) {
        failed.push(id);
        setSelectionError(errorMessage(problem));
      }
    }
    setSelected(failed);
    if (!failed.length) setSelecting(false);
    setBusy(false);
    refresh();
  }
  function downloadSelection() {
    for (const item of page?.items ?? []) {
      if (!selected.includes(item.id)) continue;
      const link = document.createElement('a');
      link.href = api.mediaUrl(item.id, 'original');
      link.download = item.originalName;
      document.body.append(link);
      link.click();
      link.remove();
    }
  }
  function closePicker() {
    setQuery(
      (value) => {
        const next = new URLSearchParams(value);
        next.delete('add');
        return next;
      },
      { replace: true },
    );
  }
  async function changeAlbum(cover = false) {
    if (!albumId) return;
    setBusy(true);
    setSelectionError('');
    try {
      if (cover)
        setAlbum(await api.updateAlbum(albumId, { coverId: selected[0] }));
      else await api.changeAlbumItems(albumId, 'remove', selected);
      setSelected([]);
      refresh();
    } catch (problem) {
      setSelectionError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {albumId && (
        <ButtonLink to="/library/albums" variant="subtle">
          <Icon name="back" /> Álbumes
        </ButtonLink>
      )}
      <PageHeading
        title={title}
        actions={
          selecting ? undefined : (
            <>
              {albumId && album && !adding && (
                <ButtonLink
                  to={`/library?album=${encodeURIComponent(albumId)}&add=1`}
                >
                  <Icon name="plus" /> Añadir fotos y vídeos
                </ButtonLink>
              )}
              {!!ids.length && (
                <Button variant="secondary" onClick={() => setSelecting(true)}>
                  Seleccionar
                </Button>
              )}
            </>
          )
        }
      />
      {album && (
        <p className={styles.albumDetails}>
          {album.description && `${album.description} · `}
          {album.count} {album.count === 1 ? 'elemento' : 'elementos'}
        </p>
      )}
      {view === 'archive' && (
        <p className={styles.albumDetails}>
          El contenido archivado se conserva fuera de la vista principal.
        </p>
      )}
      {albumError && <Feedback error>{albumError}</Feedback>}
      {albumFeedback && <Feedback>{albumFeedback}</Feedback>}
      {adding && albumId && album && (
        <AlbumMediaPicker
          key={albumId}
          albumId={albumId}
          onCancel={closePicker}
          onAdded={(count) => {
            setAlbum((previous) =>
              previous
                ? { ...previous, count: previous.count + count }
                : previous,
            );
            setAlbumFeedback(
              count === 1
                ? 'Se añadió un archivo al álbum.'
                : `Se añadieron ${count} archivos al álbum.`,
            );
            closePicker();
            refresh();
          }}
        />
      )}
      {searching && (
        <MediaSearchForm
          key={locationSearch}
          initial={search}
          onSearch={setFilters}
        />
      )}
      {selecting && (
        <SelectionToolbar
          ids={selected}
          view={view}
          busy={busy}
          onClose={() => {
            setSelecting(false);
            setSelected([]);
          }}
          onChange={(changes) => void changeSelection(changes)}
          onDownload={android ? undefined : downloadSelection}
          onAdded={() => {
            setSelecting(false);
            setSelected([]);
          }}
          onUnlink={albumId ? () => void changeAlbum() : undefined}
          onCover={
            albumId && selected.length === 1
              ? () => void changeAlbum(true)
              : undefined
          }
        />
      )}
      {selectionError && <Feedback error>{selectionError}</Feedback>}
      {error && (
        <>
          <Feedback error>{error}</Feedback>
          {!page && (
            <Button variant="secondary" onClick={refresh}>
              Reintentar
            </Button>
          )}
        </>
      )}
      {!page && !error && (
        <div role="status" className={styles.skeleton}>
          <span className="sr-only">Cargando biblioteca…</span>
          {[1, 2, 3, 4, 5, 6].map((tile) => (
            <span key={tile} aria-hidden="true" />
          ))}
        </div>
      )}
      {page?.items.length === 0 && !error && (
        <section className={styles.empty}>
          <Icon
            name={
              view === 'trash'
                ? 'trash'
                : view === 'favorites'
                  ? 'favorite'
                  : searching
                    ? 'search'
                    : 'photos'
            }
          />
          <h2>{message[0]}</h2>
          {message[1] && <p>{message[1]}</p>}
          {searching ? (
            <Button variant="secondary" onClick={() => setFilters({})}>
              Limpiar filtros
            </Button>
          ) : !albumId && view === 'library' ? (
            <ButtonLink to="/library/manage#upload">
              Subir fotografías
            </ButtonLink>
          ) : (
            view === 'favorites' && (
              <ButtonLink to="/library" variant="secondary">
                Ver fotografías
              </ButtonLink>
            )
          )}
        </section>
      )}
      {!!ids.length && (
        <MediaGrid
          groups={groups}
          ids={ids}
          selecting={selecting}
          selected={selected}
          disabled={busy}
          onSelect={(id) =>
            setSelected((value) =>
              value.includes(id)
                ? value.filter((item) => item !== id)
                : [...value, id],
            )
          }
        />
      )}
      {page?.nextCursor && (
        <div ref={more} className={styles.loadMore}>
          <Button
            variant="secondary"
            onClick={() => void loadMore()}
            disabled={loadingMore}
          >
            {loadingMore ? 'Cargando…' : 'Cargar más'}
          </Button>
        </div>
      )}
    </>
  );
}

import {
  type Album,
  type FolderReference,
  type MediaSearch,
  type MediaTimelineScope,
  type MediaUpdate,
  type MediaView,
  mediaSearchFields,
  mediaSearchSchema,
  mediaTimelineScopeSchema,
  type ReviewState,
  reviewLimit,
} from '@photos/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  android,
  api,
  canManageLibrary,
  errorMessage,
} from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Icon } from '../../core/Icon';
import { PageHeading } from '../../core/PageHeading';
import { HelpLink } from '../Help/HelpLink';
import { AlbumActions } from './AlbumActions';
import { AlbumMediaPicker } from './AlbumMediaPicker';
import styles from './LibraryPage.module.css';
import { groupByMonth, MediaGrid } from './MediaGrid';
import { MediaSearchForm } from './MediaSearchForm';
import { OrganizationBreadcrumbs } from './OrganizationNavigation';
import { needLabels, reviewLabels, reviewTitle } from './review-labels';
import { nextFilteredReview, type ReviewNavigation } from './reviewNavigation';
import {
  collectReviewSelection,
  reviewSelectionLimit,
  runReviewBatches,
} from './reviewSelection';
import { SelectionPeriod } from './SelectionPeriod';
import { SelectionToolbar } from './SelectionToolbar';
import { ShareFamilySelection } from './ShareFamilySelection';
import { SmartAlbumDialog } from './SmartAlbumDialog';
import {
  periodLabel,
  TimelineControls,
  TimelineOverview,
  TimelineRail,
  type TimelineView,
  timelineYears,
} from './TimelineNavigation';
import timelineStyles from './TimelineNavigation.module.css';
import { useMediaCatalog } from './useMediaCatalog';
import {
  useGalleryDensity,
  useMediaTimeline,
  useVisiblePeriod,
} from './useMediaTimeline';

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
  archive: [
    'El archivo está vacío',
    'Los recuerdos archivados aparecerán aquí. Puedes devolverlos a Fotografías cuando quieras.',
  ],
  trash: [
    'La papelera está vacía',
    'Cuando envíes un recuerdo a la papelera, podrás recuperarlo desde esta vista.',
  ],
};
const filterKeys = Object.keys(mediaSearchFields) as (keyof MediaSearch)[];
const categories = [
  { kind: undefined, label: 'Todos' },
  { kind: 'photo', label: 'Fotos' },
  { kind: 'video', label: 'Vídeos' },
] as const;

export function LibraryPage() {
  const [query] = useSearchParams();
  const albumId = query.get('album') || undefined;
  const importId = query.get('import') || undefined;
  const folderId = query.get('folder') || undefined;
  const unorganized = query.get('unorganized') === '1';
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
  if (view !== 'library' || albumId) {
    delete filters.need;
    delete filters.review;
  }
  const chronological =
    view === 'library' &&
    !albumId &&
    !importId &&
    !folderId &&
    !unorganized &&
    !query.has('search') &&
    !Object.keys(filters).length;
  const timeline = useMediaTimeline(chronological);
  const selectedPeriod = mediaTimelineScopeSchema.safeParse(
    query.get('period'),
  );
  const period = chronological
    ? selectedPeriod.success
      ? selectedPeriod.data
      : 'all'
    : undefined;
  const requestedMode = query.get('timelineView');
  const mode =
    chronological && (requestedMode === 'years' || requestedMode === 'months')
      ? requestedMode
      : 'photos';
  const key = JSON.stringify([
    view,
    albumId,
    folderId,
    unorganized,
    filters,
    period,
    mode,
  ]);
  return (
    <LibraryContent
      key={key}
      view={view}
      albumId={albumId}
      filters={filters}
      period={period}
      mode={mode}
      timeline={timeline}
      importId={importId}
      folderId={folderId}
      unorganized={unorganized}
    />
  );
}

function LibraryContent({
  view,
  albumId,
  filters,
  period,
  mode,
  timeline,
  importId,
  folderId,
  unorganized,
}: {
  view: MediaView;
  albumId?: string;
  filters: MediaSearch;
  period?: MediaTimelineScope;
  mode: TimelineView;
  timeline: ReturnType<typeof useMediaTimeline>;
  importId?: string;
  folderId?: string;
  unorganized?: boolean;
}) {
  const [query, setQuery] = useSearchParams();
  const { state, search: locationSearch } = useLocation();
  const navigate = useNavigate();
  const requestedAdding = Boolean(albumId && query.get('add') === '1');
  const searching = query.has('search');
  const [album, setAlbum] = useState<Album>();
  const [albumPath, setAlbumPath] = useState<FolderReference[]>([]);
  const [albumError, setAlbumError] = useState('');
  const manage = canManageLibrary();
  const organizeAlbum = album?.canOrganize === true && !album.rules;
  const adding = requestedAdding && (manage || album?.canOrganize === true);
  const [selecting, setSelecting] = useState(
    manage && state?.selectPeriod === true,
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [selectionError, setSelectionError] = useState('');
  const [albumFeedback, setAlbumFeedback] = useState('');
  const [showRules, setShowRules] = useState(false);
  const selectionAnchor = useRef<string>(undefined);
  const selectionRevisions = useRef(new Map<string, number>());
  const stopReview = useRef(false);
  const [batchProgress, setBatchProgress] = useState<{
    done: number;
    total: number;
  }>();
  const filterKey = JSON.stringify(filters);
  // Keep the catalogue request stable when only unrelated state changes.
  const search = useMemo(
    () => JSON.parse(filterKey) as MediaSearch,
    [filterKey],
  );
  const catalogPeriod =
    period ??
    (view === 'library' && !albumId && Object.keys(search).length
      ? 'all'
      : undefined);
  const organizing = Boolean(search.review || search.need);
  const scopedReview =
    organizing ||
    (view === 'library' &&
      !albumId &&
      (searching || Boolean(period && period !== 'all')));
  const {
    page,
    error,
    loadingMore,
    refresh,
    loadMore,
    revalidate,
    revalidationError,
  } = useMediaCatalog(
    view,
    albumId,
    search,
    undefined,
    catalogPeriod,
    mode === 'photos',
    importId,
    folderId,
    unorganized,
  );
  const [density, setDensity] = useGalleryDensity();
  const years = useMemo(
    () =>
      timelineYears([
        ...(timeline.summary?.months ?? []),
        ...(timeline.summary?.yearOnly ?? []),
      ]),
    [timeline.summary],
  );
  const undated = timeline.summary?.undated ?? 0;
  const periods = useMemo(
    () => [
      ...years.flatMap((entry) => entry.months.map(({ period }) => period)),
      ...(undated ? ['unknown'] : []),
    ],
    [years, undated],
  );
  const visible = useVisiblePeriod(period === 'all' && mode === 'photos', page);
  const active = period && period !== 'all' ? period : (visible ?? periods[0]);
  const activeYear = active === 'unknown' ? undefined : active?.slice(0, 4);
  const year =
    mode === 'months'
      ? (query.get('year') ?? activeYear)
      : (activeYear ?? query.get('year') ?? undefined);
  const position = active ? periods.indexOf(active) : -1;
  const more = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  const focusedPeriod = useRef(false);
  const resultsHeading = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!page || focusedPeriod.current || !state?.timelineJump) return;
    document
      .querySelector<HTMLElement>('main h2[data-period]')
      ?.focus({ preventScroll: true });
    focusedPeriod.current = true;
  }, [page, state]);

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
    let tile =
      document.getElementById(`media-tile-${state.restoreId}`) ??
      (organizing && typeof state.restoreNeighbor === 'string'
        ? document.getElementById(`media-tile-${state.restoreNeighbor}`)
        : null);
    const canLoadTowardEntry =
      !scopedReview ||
      (typeof state.restoreDepth === 'number' &&
        page.items.length < state.restoreDepth);
    if (
      !tile &&
      page.nextCursor &&
      !loadingMore &&
      !error &&
      canLoadTowardEntry
    ) {
      void loadMore();
      return;
    }
    if (
      !tile &&
      scopedReview &&
      !loadingMore &&
      (!page.nextCursor || !canLoadTowardEntry)
    )
      tile =
        document.getElementById(`media-tile-${page.items.at(-1)?.id}`) ??
        resultsHeading.current;
    if (!tile) return;
    const frame = requestAnimationFrame(() => {
      tile.focus({ preventScroll: true });
      if (typeof state.scroll === 'number' && state.scroll > 0)
        window.scrollTo(0, state.scroll);
      tile.scrollIntoView?.({ block: 'nearest' });
      restored.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [error, loadMore, loadingMore, organizing, page, scopedReview, state]);

  const groups = useMemo(() => groupByMonth(page?.items ?? []), [page]);
  const ids = groups.flatMap(([, items]) => items.map((item) => item.id));
  const title =
    (unorganized
      ? 'Contenido sin organizar'
      : folderId
        ? 'Fotografías de la carpeta'
        : undefined) ??
    reviewTitle(search) ??
    (albumId
      ? (album?.name ?? 'Álbum')
      : search.area
        ? 'Fotos de esta zona'
        : searching
          ? 'Buscar'
          : titles[view]);
  const message = organizing
    ? ['No hay archivos con estos filtros']
    : searching
      ? [
          'No encontramos resultados',
          'Prueba con otros términos o modifica los filtros.',
        ]
      : albumId
        ? ['El álbum está vacío']
        : period && period !== 'all'
          ? ['No hay archivos en este periodo']
          : folderId
            ? ['La carpeta aún no tiene fotografías directas']
            : empty[view];

  function selectTile(id: string, range: boolean) {
    const from = ids.indexOf(selectionAnchor.current ?? '');
    const to = ids.indexOf(id);
    const next =
      scopedReview && range && from >= 0 && to >= 0
        ? Array.from(
            new Set([
              ...selected,
              ...ids.slice(Math.min(from, to), Math.max(from, to) + 1),
            ]),
          )
        : selected.includes(id)
          ? selected.filter((item) => item !== id)
          : [...selected, id];
    if (scopedReview && next.length > reviewSelectionLimit) {
      setSelectionError(`Selecciona hasta ${reviewSelectionLimit} archivos.`);
      return;
    }
    selectionAnchor.current = id;
    setSelectionError('');
    setSelected(next);
  }

  async function selectResults() {
    setBusy(true);
    setSelectionError('');
    try {
      const result = await collectReviewSelection((cursor) =>
        api.listMedia(
          cursor,
          undefined,
          view,
          albumId,
          search,
          undefined,
          catalogPeriod,
          { limit: reviewLimit },
        ),
      );
      if (!result) {
        setSelectionError(
          `Hay más de ${reviewSelectionLimit} resultados. Reduce la búsqueda por fecha u otro filtro.`,
        );
        return;
      }
      selectionRevisions.current = result;
      setSelected([...result.keys()]);
    } catch (failure) {
      setSelectionError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function startFilteredReview() {
    setBusy(true);
    setSelectionError('');
    const filter = { search, period: catalogPeriod ?? 'all' } as const;
    try {
      const entry = await nextFilteredReview(filter);
      if (!entry) {
        await revalidate();
        return;
      }
      const reviewNavigation: ReviewNavigation = {
        filter,
        entries: [entry],
        index: 0,
        processed: 0,
      };
      navigate(`/library${locationSearch}`, {
        replace: true,
        state: {
          ...state,
          restoreId: entry.id,
          restoreNeighbor: ids[1],
          restoreDepth: ids.length,
          scroll: window.scrollY,
        },
      });
      navigate(`/library/${entry.id}?queue=1`, {
        state: { search: locationSearch, galleryEntry: true, reviewNavigation },
      });
    } catch (failure) {
      setSelectionError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function updateReview(state: ReviewState) {
    const revisions = new Map(
      page?.items.map((item) => [item.id, item.review?.revision ?? 0]),
    );
    const targets = selected.map((id) => ({
      id,
      revision: selectionRevisions.current.get(id) ?? revisions.get(id) ?? 0,
    }));
    setBusy(true);
    setSelectionError('');
    setAlbumFeedback('');
    stopReview.current = false;
    setBatchProgress({ done: 0, total: targets.length });
    const pending = new Set(targets.map(({ id }) => id));
    let completed = 0;
    let conflicts = 0;
    let unavailable = 0;
    try {
      await runReviewBatches(
        targets,
        () => stopReview.current,
        async (batch) => {
          const { items } = await api.updateReview({
            state,
            targets: batch,
          });
          for (const { id, status } of items) {
            if (status === 'conflict') conflicts++;
            else {
              pending.delete(id);
              if (status === 'unavailable') unavailable++;
              else completed++;
            }
          }
          setBatchProgress({
            done: completed + conflicts + unavailable,
            total: targets.length,
          });
          const stale = items
            .filter(({ status }) => status === 'conflict')
            .map(({ id }) => id);
          if (stale.length) {
            const current = await api.listMedia(
              undefined,
              undefined,
              'library',
              undefined,
              {},
              undefined,
              undefined,
              {
                only: stale,
                limit: stale.length,
              },
            );
            for (const item of current.items)
              selectionRevisions.current.set(
                item.id,
                item.review?.revision ?? 0,
              );
          }
        },
      );
      if (conflicts || unavailable)
        setSelectionError(
          `${conflicts} archivos cambiaron y ${unavailable} ya no están disponibles. Actualiza la selección antes de reintentar.`,
        );
    } catch (failure) {
      setSelectionError(errorMessage(failure));
    } finally {
      setSelected([...pending]);
      if (!pending.size) setSelecting(false);
      setAlbumFeedback(
        `${completed} de ${targets.length} archivos procesados. ${pending.size} ${pending.size === 1 ? 'queda' : 'quedan'} en la selección.`,
      );
      setBatchProgress(undefined);
      setBusy(false);
      if (completed || conflicts || unavailable) void revalidate();
    }
  }

  function refreshAffected(affected: string[]) {
    if (!organizing) {
      refresh();
      timeline.reload();
      return;
    }
    if (affected.length) void revalidate();
  }

  function showTimeline(
    next: TimelineView,
    targetYear?: string,
    targetPeriod?: string,
  ) {
    const updated = new URLSearchParams(query);
    if (next === 'photos') updated.delete('timelineView');
    else updated.set('timelineView', next);
    if (targetPeriod) {
      if (targetPeriod === 'all') updated.delete('period');
      else updated.set('period', targetPeriod);
      if (targetPeriod !== 'all' && targetPeriod !== 'unknown')
        updated.set('year', targetPeriod.slice(0, 4));
    }
    if (targetYear) updated.set('year', targetYear);
    if (updated.toString() !== query.toString())
      setQuery(updated, { state: { timelineJump: Boolean(targetPeriod) } });
    if (window.scrollY > 0) window.scrollTo(0, 0);
  }
  const showPeriod = (value: string) =>
    showTimeline('photos', undefined, value);

  function setFilters(value: MediaSearch) {
    setQuery(
      (existing) => {
        const updated = new URLSearchParams(existing);
        for (const key of filterKeys) {
          if (key === 'area') continue;
          if (!searching && (key === 'review' || key === 'need')) continue;
          const filter = value[key];
          if (filter !== undefined) updated.set(key, String(filter));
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
    if (organizing)
      refreshAffected(selected.filter((id) => !failed.includes(id)));
    else {
      refresh();
      if (period) timeline.reload();
    }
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
  useEffect(() => {
    if (!album?.folderId) return;
    const request = new AbortController();
    void api
      .listOrganization({ folderId: album.folderId }, request.signal)
      .then(({ breadcrumbs }) => {
        if (!request.signal.aborted) setAlbumPath(breadcrumbs);
      })
      .catch(() => undefined);
    return () => request.abort();
  }, [album?.folderId]);

  async function changeAlbum(
    cover: 'selected' | 'automatic' | 'remove' = 'remove',
  ) {
    if (!albumId) return;
    setBusy(true);
    setSelectionError('');
    try {
      if (cover !== 'remove')
        setAlbum(
          await api.updateAlbum(albumId, {
            coverId: cover === 'automatic' ? null : selected[0],
          }),
        );
      else await api.changeAlbumItems(albumId, 'remove', selected);
      if (cover !== 'remove') {
        setSelecting(false);
        setAlbumFeedback(
          cover === 'automatic'
            ? 'Portada automática activada.'
            : 'Portada del álbum actualizada.',
        );
      }
      setSelected([]);
      refresh();
    } catch (problem) {
      setSelectionError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={period && periods.length ? timelineStyles.layout : undefined}
    >
      <div className={timelineStyles.content}>
        {organizing && (
          <ButtonLink variant="subtle" to="/library/organize">
            Volver a Organizar
          </ButtonLink>
        )}
        {search.area && (
          <div className={styles.actions}>
            <ButtonLink
              variant="subtle"
              to={`/library/places?${new URLSearchParams({
                area:
                  typeof state?.placesArea === 'string'
                    ? state.placesArea
                    : search.area,
              })}`}
            >
              Volver al mapa
            </ButtonLink>
            <Button
              type="button"
              variant="subtle"
              onClick={() => {
                const next = new URLSearchParams(query);
                next.delete('area');
                setQuery(next);
              }}
            >
              Quitar zona
            </Button>
          </div>
        )}
        {importId && (
          <Feedback>
            Filtrando recuerdos de la importación {importId.slice(0, 8)}…{' '}
            <ButtonLink variant="subtle" to="/library">
              Ver toda la biblioteca
            </ButtonLink>
          </Feedback>
        )}
        {albumId && (
          <OrganizationBreadcrumbs path={albumPath} album={album?.name} />
        )}
        <div ref={resultsHeading} tabIndex={-1}>
          <PageHeading
            title={title}
            actions={
              selecting ? undefined : (
                <>
                  <HelpLink
                    article={
                      albumId ? 'albums' : search.area ? 'places' : 'library'
                    }
                    section={
                      album?.rules
                        ? 'guardar-un-álbum-inteligente'
                        : searching && !albumId && !search.area
                          ? 'combinar-filtros'
                          : undefined
                    }
                    topic={
                      albumId
                        ? 'álbumes'
                        : search.area
                          ? 'Lugares'
                          : 'Fotografías'
                    }
                  />
                  {albumId &&
                    album &&
                    !album.rules &&
                    !adding &&
                    (manage || album.canOrganize) && (
                      <ButtonLink
                        to={`/library?album=${encodeURIComponent(albumId)}&add=1`}
                      >
                        <Icon name="plus" /> Añadir fotos y vídeos
                      </ButtonLink>
                    )}
                  {album?.rules && canManageLibrary() && (
                    <Button
                      variant="secondary"
                      onClick={() => setShowRules(true)}
                    >
                      Editar reglas
                    </Button>
                  )}
                  {manage && album?.customCoverId && !adding && (
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void changeAlbum('automatic')}
                    >
                      Usar portada automática
                    </Button>
                  )}
                  {album && !adding && (manage || organizeAlbum) && (
                    <AlbumActions
                      album={album}
                      path={albumPath}
                      onUpdated={(value, message) => {
                        if (!value.folderId) setAlbumPath([]);
                        setAlbum(value);
                        setAlbumFeedback(message);
                      }}
                    />
                  )}
                  {(manage || organizeAlbum) &&
                    !adding &&
                    mode === 'photos' &&
                    !!ids.length && (
                      <Button
                        variant="secondary"
                        onClick={() => setSelecting(true)}
                      >
                        Seleccionar
                      </Button>
                    )}
                  {manage && scopedReview && !adding && !!ids.length && (
                    <Button
                      disabled={busy}
                      onClick={() => void startFilteredReview()}
                    >
                      Revisar estos resultados
                    </Button>
                  )}
                </>
              )
            }
          />
        </div>
        {period && (
          <TimelineControls
            view={mode}
            setView={(next) => showTimeline(next, year)}
            density={density}
            setDensity={setDensity}
            active={active}
            years={years}
            undated={undated}
            onPeriod={showPeriod}
          />
        )}
        {period && timeline.error && (
          <Feedback error>
            {timeline.error}{' '}
            <Button variant="secondary" onClick={timeline.reload}>
              Reintentar cronología
            </Button>
          </Feedback>
        )}
        {period &&
          mode !== 'photos' &&
          (timeline.summary ? (
            periods.length ? (
              <TimelineOverview
                years={years}
                year={year}
                view={mode}
                undated={undated}
                onYear={(value) => showTimeline('months', value)}
                onPeriod={showPeriod}
              />
            ) : (
              <Feedback>Tu biblioteca está vacía.</Feedback>
            )
          ) : (
            !timeline.error && <Feedback>Cargando cronología…</Feedback>
          ))}
        {period && period !== 'all' && mode === 'photos' && (
          <nav
            className={timelineStyles.neighbors}
            aria-label="Periodos cercanos"
          >
            {position > 0 && (
              <Button
                variant="subtle"
                onClick={() => showPeriod(periods[position - 1] ?? 'all')}
              >
                {periodLabel(periods[position - 1])}
              </Button>
            )}
            <Button variant="subtle" onClick={() => showPeriod('all')}>
              Todos los periodos
            </Button>
            {position >= 0 && position + 1 < periods.length && (
              <Button
                variant="subtle"
                onClick={() => showPeriod(periods[position + 1] ?? 'all')}
              >
                {periodLabel(periods[position + 1])}
              </Button>
            )}
          </nav>
        )}
        {album && (
          <p className={styles.albumDetails}>
            {album.rules && 'Álbum inteligente · '}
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
        {adding && albumId && album && !album.rules && (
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
        {organizing && (
          <div className={styles.filterBar}>
            <label>
              Categoría{' '}
              <select
                value={search.need ?? ''}
                onChange={(event) => {
                  const next = new URLSearchParams(query);
                  if (event.target.value) next.set('need', event.target.value);
                  else next.delete('need');
                  if (!next.has('need') && !next.has('review'))
                    next.set('review', 'pending');
                  setQuery(next);
                }}
              >
                <option value="">Todas</option>
                {Object.entries(needLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Revisión{' '}
              <select
                value={search.review ?? ''}
                onChange={(event) => {
                  const next = new URLSearchParams(query);
                  if (event.target.value)
                    next.set('review', event.target.value);
                  else next.delete('review');
                  setQuery(next);
                }}
              >
                <option value="">Todos los estados</option>
                {Object.entries(reviewLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {(searching || organizing) && (
          <MediaSearchForm
            key={locationSearch}
            initial={search}
            onSearch={setFilters}
            organizationFilters={
              manage && searching && view === 'library' && !albumId
            }
          />
        )}
        {searching && (
          <div className={styles.actions}>
            {categories.map(({ kind, label }) => (
              <Button
                key={label}
                type="button"
                variant={search.kind === kind ? 'secondary' : 'subtle'}
                aria-pressed={search.kind === kind}
                onClick={() => setFilters({ ...search, kind })}
              >
                {label}
              </Button>
            ))}
            {manage &&
              view === 'library' &&
              !albumId &&
              !importId &&
              Object.keys(search).length > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowRules(true)}
                >
                  Guardar como álbum inteligente
                </Button>
              )}
          </div>
        )}
        {search.tag && (
          <Button
            variant="secondary"
            onClick={() => {
              const next = new URLSearchParams(query);
              next.delete('tag');
              setQuery(next);
            }}
          >
            Quitar filtro de etiqueta
          </Button>
        )}
        {selecting && scopedReview && (
          <SelectionPeriod
            disabled={busy}
            onApply={(from, to) => {
              const next = new URLSearchParams(query);
              next.delete('period');
              next.delete('timelineView');
              next.set('search', '1');
              next.set('from', from);
              next.set('to', to);
              setQuery(next, { state: { selectPeriod: true } });
            }}
          />
        )}
        {selecting && (
          <SelectionToolbar
            ids={selected}
            albumOnly={!manage}
            view={view}
            busy={busy}
            onClose={() => {
              setSelecting(false);
              setSelected([]);
              selectionRevisions.current.clear();
            }}
            onChange={(changes) => void changeSelection(changes)}
            onMetadataChanged={refreshAffected}
            onReview={
              scopedReview ? (state) => void updateReview(state) : undefined
            }
            onSelectResults={
              scopedReview ? () => void selectResults() : undefined
            }
            onSelectLoaded={
              scopedReview
                ? () => {
                    if (ids.length > reviewSelectionLimit) {
                      setSelectionError(
                        `Reduce la vista a ${reviewSelectionLimit} archivos o menos.`,
                      );
                      return;
                    }
                    selectionRevisions.current.clear();
                    setSelected(ids);
                  }
                : undefined
            }
            batchProgress={batchProgress}
            onStopBatch={() => {
              stopReview.current = true;
            }}
            onDownload={
              !canManageLibrary() ||
              android ||
              (scopedReview && selected.some((id) => !ids.includes(id)))
                ? undefined
                : downloadSelection
            }
            onAdded={(message, added) => {
              const addedIds = new Set(added);
              const remaining = selected.filter((id) => !addedIds.has(id));
              if (!remaining.length) setSelecting(false);
              setSelected(remaining);
              setAlbumFeedback(message);
              if (scopedReview) refreshAffected(added);
            }}
            onUnlink={
              albumId && album && !album.rules
                ? () => void changeAlbum()
                : undefined
            }
            onCover={
              albumId &&
              album &&
              !album.rules &&
              selected.length === 1 &&
              page?.items.some(
                (item) => item.id === selected[0] && item.kind === 'photo',
              )
                ? () => void changeAlbum('selected')
                : undefined
            }
          />
        )}
        {selecting && selected.length > 0 && manage && view !== 'trash' && (
          <ShareFamilySelection ids={selected} />
        )}
        {selectionError && <Feedback error>{selectionError}</Feedback>}
        {revalidationError && (
          <Feedback error>
            No se pudo actualizar la galería. {revalidationError}{' '}
            <Button variant="secondary" onClick={() => void revalidate()}>
              Actualizar resultados
            </Button>
          </Feedback>
        )}
        {error && !page && (
          <>
            <Feedback error>{error}</Feedback>
            <Button variant="secondary" onClick={refresh}>
              Reintentar
            </Button>
          </>
        )}
        {mode === 'photos' && !page && !error && (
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
            ) : !organizing &&
              !albumId &&
              view === 'library' &&
              (!period || period === 'all') ? (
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
            density={period || albumId ? density : undefined}
            onSelect={selectTile}
          />
        )}
        {page?.nextCursor && (
          <div ref={more} className={styles.loadMore}>
            {error && <Feedback error>{error}</Feedback>}
            <Button
              variant="secondary"
              onClick={() => void loadMore()}
              disabled={loadingMore}
            >
              {loadingMore
                ? 'Cargando…'
                : error
                  ? 'Reintentar carga'
                  : 'Cargar más'}
            </Button>
          </div>
        )}
        {page && !!ids.length && !page.nextCursor && (
          <p role="status" className={styles.catalogEnd}>
            Has llegado al final.
          </p>
        )}
      </div>
      {period && (
        <TimelineRail
          years={years}
          periods={periods}
          active={active}
          onPeriod={showPeriod}
        />
      )}
      {showRules && (
        <SmartAlbumDialog
          album={album?.rules ? album : undefined}
          rules={album?.rules ?? search}
          onClose={() => setShowRules(false)}
          onSaved={(value) => {
            setShowRules(false);
            if (value.id === albumId) {
              setAlbum(value);
              setAlbumFeedback('Reglas guardadas.');
              refresh();
            } else {
              navigate(`/library?album=${value.id}`);
            }
          }}
        />
      )}
    </div>
  );
}

import type { MediaItem, ReviewState } from '@photos/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAndroidBackButton } from '../../../hooks/useAndroidBackButton';
import {
  android,
  api,
  canManageLibrary,
  errorMessage,
} from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import { Icon } from '../../core/Icon';
import { IconButton } from '../../core/IconButton';
import { FamilyModeSelector } from '../../views/FamilyModeSelector';
import { MediaActions } from './MediaActions';
import { MediaImage } from './MediaImage';
import styles from './MediaViewer.module.css';
import { reviewLabels } from './review-labels';
import {
  nextFilteredReview,
  type ReviewNavigation,
  saveQueuePosition,
} from './reviewNavigation';
import { ViewerInfo, type ViewerTab } from './ViewerInfo';

type ViewerPanel = 'info' | 'actions' | undefined;

const compactQuery = '(max-width: 1023px)';

function Viewer({
  id,
  panel,
  setPanel,
  tab,
  setTab,
}: {
  id: string;
  panel: ViewerPanel;
  setPanel: (panel: ViewerPanel) => void;
  tab: ViewerTab;
  setTab: (tab: ViewerTab) => void;
}) {
  const [media, setMedia] = useState<MediaItem>();
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(false);
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [queueEnd, setQueueEnd] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState('');
  const location = useLocation();
  const { state } = location;
  const compare = new URLSearchParams(location.search).get('compare') === '1';
  const [undo, setUndo] = useState<ReviewNavigation['undo']>(
    state?.reviewNavigation?.undo,
  );
  const [compact, setCompact] = useState(
    () => globalThis.matchMedia?.(compactQuery).matches ?? false,
  );
  const activeRequest = useRef<AbortController | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const queue = new URLSearchParams(location.search).get('queue') === '1';
  const navigation: ReviewNavigation = state?.reviewNavigation ?? {
    entries: [{ id }],
    index: 0,
    processed: 0,
  };
  const [processed, setProcessed] = useState(navigation.processed);
  const alive = useRef(false);
  const actionPending = useRef(false);
  const navigate = useNavigate();
  const ids: string[] = Array.isArray(state?.ids)
    ? state.ids.filter((value: unknown) => typeof value === 'string')
    : [];
  const position = ids.indexOf(id);
  const previous = position > 0 ? ids[position - 1] : undefined;
  const next = position >= 0 ? ids[position + 1] : undefined;
  const originSearch =
    typeof state?.search === 'string' && state.search.startsWith('?')
      ? state.search
      : '';
  const galleryItem = typeof state?.returnId === 'string' ? state.returnId : id;
  const organization = new URLSearchParams(originSearch);
  const reviewing =
    queue || organization.has('review') || organization.has('need');

  useAndroidBackButton(location.pathname);
  const fromGallery = state?.galleryEntry === true;
  const placesReturn =
    typeof state?.placesReturn === 'string' &&
    state.placesReturn.startsWith('/library/places?')
      ? state.placesReturn
      : undefined;
  const closeViewer = useCallback(() => {
    if (placesReturn) {
      navigate(placesReturn, { replace: true });
      return;
    }
    if (queue && !originSearch) {
      navigate('/library/organize', { replace: true });
      return;
    }
    if (fromGallery) {
      navigate(-1);
      return;
    }
    navigate(`/library${originSearch}`, {
      replace: true,
      state: { restoreId: galleryItem, scroll: state?.scroll },
    });
  }, [
    fromGallery,
    navigate,
    originSearch,
    galleryItem,
    state?.scroll,
    queue,
    placesReturn,
  ]);

  const load = useCallback(() => {
    activeRequest.current?.abort();
    const request = new AbortController();
    activeRequest.current = request;
    void api
      .getMedia(id, request.signal)
      .then((value) => {
        if (!request.signal.aborted) setMedia(value);
      })
      .catch((failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      });
  }, [id]);

  useEffect(() => {
    alive.current = true;
    load();
    return () => {
      alive.current = false;
      activeRequest.current?.abort();
    };
  }, [load]);

  useEffect(() => {
    if (!queue || navigation.filter) return;
    let active = true;
    void saveQueuePosition(id, () => active).catch((failure) => {
      if (active) setReviewFeedback(errorMessage(failure));
    });
    return () => {
      active = false;
    };
  }, [id, queue, navigation.filter]);

  const loaded = Boolean(media);
  useEffect(() => {
    if (loaded && queue && !compact)
      heading.current?.focus({ preventScroll: true });
  }, [loaded, queue, compact]);

  function openQueue(entry: ReviewNavigation, index: number) {
    const target = entry.entries[index];
    if (!alive.current || !target) return;
    navigate(`/library/${target.id}?queue=1`, {
      replace: true,
      state: {
        ...state,
        reviewPanel: panel,
        reviewNavigation: { ...entry, index },
      },
    });
  }

  async function advanceReview(entry: ReviewNavigation) {
    if (entry.index < entry.entries.length - 1) {
      openQueue(entry, entry.index + 1);
      return;
    }
    let target: ReviewNavigation['entries'][number] | undefined;
    if (entry.filter) {
      let cursor = entry.entries[entry.index]?.cursor;
      const visited = new Set(entry.entries.map(({ id }) => id));
      while (cursor && alive.current) {
        const found = await nextFilteredReview(entry.filter, cursor);
        if (!found || !visited.has(found.id)) {
          target = found;
          break;
        }
        cursor = found.cursor;
      }
    } else {
      const result = await api.nextReview(id);
      if (result.id) target = { id: result.id };
    }
    if (target) {
      const entries = [...entry.entries, target].slice(-100);
      openQueue({ ...entry, entries }, entries.length - 1);
    } else if (alive.current) setQueueEnd(true);
  }

  async function reviewFile(requested?: ReviewState) {
    const current = media?.review;
    if (
      actionPending.current ||
      (requested && (!current || media.archived || media.trashedAt))
    )
      return;
    actionPending.current = true;
    setReviewBusy(true);
    setReviewFeedback('');
    try {
      let entry = { ...navigation, undo, processed };
      if (requested && current) {
        const { items } = await api.updateReview({
          state: requested,
          targets: [{ id, revision: current.revision }],
        });
        if (!alive.current) return;
        const status = items[0]?.status;
        if (status === 'conflict' || status === 'unavailable') {
          setReviewFeedback(
            'El archivo cambió o ya no está disponible. Se actualizará el visor.',
          );
          load();
          return;
        }
        if (queue && status === 'applied') {
          const decision = {
            id,
            name: media.title ?? media.originalName,
            state: current.state,
            revision: current.revision + 1,
          };
          setUndo(decision);
          setProcessed(entry.processed + 1);
          entry = { ...entry, undo: decision, processed: entry.processed + 1 };
        }
        if (status === 'applied') {
          setMedia(
            (item) =>
              item && {
                ...item,
                review: {
                  ...current,
                  state: requested,
                  revision: current.revision + 1,
                },
              },
          );
        } else if (!queue) load();
        setReviewFeedback('Revisión guardada.');
      }
      if (queue) await advanceReview(entry);
    } catch (failure) {
      setReviewFeedback(errorMessage(failure));
    } finally {
      actionPending.current = false;
      setReviewBusy(false);
    }
  }

  async function undoReview() {
    if (!undo || actionPending.current) return;
    actionPending.current = true;
    setReviewBusy(true);
    try {
      const { items } = await api.updateReview({
        state: undo.state,
        undo: true,
        targets: [{ id: undo.id, revision: undo.revision }],
      });
      if (!alive.current) return;
      const restored = items[0]?.status === 'applied';
      setReviewFeedback(
        restored
          ? `Revisión restaurada en ${undo.name}.`
          : 'El archivo cambió o salió de la biblioteca. No se pudo deshacer.',
      );
      setUndo(undefined);
      if (undo.id === id) load();
    } catch (failure) {
      if (alive.current) setReviewFeedback(errorMessage(failure));
    } finally {
      actionPending.current = false;
      setReviewBusy(false);
    }
  }
  useEffect(() => {
    const query = globalThis.matchMedia?.(compactQuery);
    if (!query) return;
    const update = () => setCompact(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  function onKey(event: KeyboardEvent) {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.repeat ||
      document.querySelector('dialog[open], [data-metadata-editor]') ||
      document.fullscreenElement ||
      (event.target instanceof HTMLElement &&
        event.target.closest(
          'input, textarea, select, video, dialog, [contenteditable]',
        ))
    )
      return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (panel) setPanel(undefined);
      else if (zoom) setZoom(false);
      else closeViewer();
      return;
    }
    if (queue) {
      const key = event.key.toLowerCase();
      if (
        actionPending.current ||
        !['r', 'o', 'f', 'arrowright', 'arrowleft'].includes(key)
      )
        return;
      event.preventDefault();
      if (key === 'arrowleft' && navigation.index > 0)
        openQueue({ ...navigation, undo, processed }, navigation.index - 1);
      if (key === 'arrowright' && !queueEnd) void reviewFile();
      if (key === 'r' && !queueEnd && media?.review?.state !== 'reviewed')
        void reviewFile('reviewed');
      if (key === 'o' && !queueEnd && media?.review?.state === 'pending')
        void reviewFile('deferred');
      if (key === 'f' && !media?.trashedAt) void favorite();
      return;
    }
    const target =
      event.key === 'ArrowLeft'
        ? previous
        : event.key === 'ArrowRight'
          ? next
          : undefined;
    if (target) {
      event.preventDefault();
      navigate(`/library/${encodeURIComponent(target)}`, {
        replace: true,
        state,
      });
    }
  }
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function refresh() {
    setMedia(undefined);
    setError('');
    load();
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await frame.current?.requestFullscreen();
    } catch {
      setError('No se pudo cambiar el modo de pantalla completa.');
    }
  }
  async function favorite() {
    if (!media || favoriteBusy) return;
    setFavoriteBusy(true);
    setError('');
    try {
      acceptMedia(await api.editMedia(id, { favorite: !media.favorite }));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setFavoriteBusy(false);
    }
  }

  function acceptMedia(updated: MediaItem) {
    if (!alive.current) return;
    setMedia((current) =>
      current?.review &&
      current.review.revision > (updated.review?.revision ?? -1)
        ? { ...updated, review: current.review }
        : updated,
    );
  }

  const manage = canManageLibrary();
  const title = media?.title ?? media?.originalName ?? 'Visor';
  const panelTitle = panel === 'actions' ? 'Más acciones' : 'Información';
  const details =
    media &&
    (panel === 'info' ? (
      <ViewerInfo
        key={`${id}:${media.modifiedAt}`}
        item={media}
        manage={manage}
        compare={compare}
        active={tab}
        onTab={setTab}
        onChange={acceptMedia}
      />
    ) : (
      <MediaActions item={media} onChange={acceptMedia} />
    ));
  const reviewControls = reviewing &&
    (queue || (media?.review && !media.trashedAt && !media.archived)) && (
      <section className={styles.reviewBar} aria-label="Revisión del archivo">
        {media?.review && <span>{reviewLabels[media.review.state]}</span>}
        {queue && <span>Decisiones en esta sesión: {processed}</span>}
        {queue && navigation.index > 0 && (
          <Button
            variant="subtle"
            disabled={reviewBusy}
            onClick={() =>
              openQueue(
                { ...navigation, undo, processed },
                navigation.index - 1,
              )
            }
          >
            Anterior
          </Button>
        )}
        {queueEnd ? (
          <>
            <span role="status">
              {navigation.filter
                ? 'No hay más archivos en este filtro.'
                : 'No hay más archivos pendientes.'}
            </span>
            {!navigation.filter && (
              <Link to="/library?review=deferred">Ver omitidos</Link>
            )}
            <Link
              to={
                originSearch ? `/library${originSearch}` : '/library/organize'
              }
            >
              {originSearch ? 'Volver a los resultados' : 'Volver a Organizar'}
            </Link>
          </>
        ) : (
          <>
            {media?.review &&
              !media.archived &&
              !media.trashedAt &&
              media.review.state !== 'reviewed' && (
                <Button
                  disabled={reviewBusy}
                  onClick={() => void reviewFile('reviewed')}
                >
                  {queue ? 'Marcar y seguir' : 'Marcar como revisado'}
                </Button>
              )}
            {media?.review &&
              !media.archived &&
              !media.trashedAt &&
              media.review.state === 'pending' && (
                <Button
                  variant="secondary"
                  disabled={reviewBusy}
                  onClick={() => void reviewFile('deferred')}
                >
                  Omitir por ahora
                </Button>
              )}
            {!queue && media?.review && media.review.state !== 'pending' && (
              <Button
                variant="secondary"
                disabled={reviewBusy}
                onClick={() => void reviewFile('pending')}
              >
                Volver a pendientes
              </Button>
            )}
            {queue && (
              <Button
                variant="subtle"
                disabled={reviewBusy}
                onClick={() => void reviewFile()}
              >
                Siguiente
              </Button>
            )}
          </>
        )}
        {undo && (
          <Button
            variant="secondary"
            disabled={reviewBusy}
            onClick={() => void undoReview()}
          >
            Deshacer revisión de {undo.name}
          </Button>
        )}
        {reviewFeedback && <span role="status">{reviewFeedback}</span>}
      </section>
    );
  return (
    <main className={styles.viewer}>
      <header className={styles.viewerBar}>
        <IconButton
          icon="back"
          label="Volver a la biblioteca"
          onClick={closeViewer}
        />
        <h1 title={title} ref={heading} tabIndex={queue ? -1 : undefined}>
          {title}
        </h1>
        <FamilyModeSelector />
        {media && (
          <div className={styles.viewerActions}>
            {!media.trashedAt && (
              <IconButton
                icon="favorite"
                label={
                  media.favorite ? 'Quitar de favoritos' : 'Marcar favorito'
                }
                aria-pressed={media.favorite}
                disabled={favoriteBusy}
                onClick={() => void favorite()}
              />
            )}
            {manage && !android && (
              <a
                className={styles.iconLink}
                href={api.mediaUrl(id, 'original')}
                title="Descargar original"
                aria-label="Descargar original"
                download={media.originalName}
              >
                <Icon name="download" />
              </a>
            )}
            <IconButton
              icon="info"
              label="Información"
              aria-expanded={panel === 'info'}
              onClick={() => setPanel(panel === 'info' ? undefined : 'info')}
            />
            {(!media.trashedAt || manage) && (
              <IconButton
                icon="more"
                label="Más acciones"
                aria-expanded={panel === 'actions'}
                onClick={() =>
                  setPanel(panel === 'actions' ? undefined : 'actions')
                }
              />
            )}
          </div>
        )}
      </header>
      {manage && !(compact && panel && details) && reviewControls}
      {error && <Feedback error>{error}</Feedback>}
      <div
        className={styles.viewerBody}
        data-panel={Boolean(panel && !compact)}
      >
        <div className={styles.canvas}>
          <div
            className={zoom ? `${styles.stage} ${styles.zoom}` : styles.stage}
            ref={frame}
          >
            {!media &&
              (error ? (
                <Button onClick={refresh}>Reintentar</Button>
              ) : (
                <span role="status">Cargando archivo…</span>
              ))}
            {media?.kind === 'video' &&
            !android &&
            (manage || media.processingStatus === 'ready') ? (
              // biome-ignore lint/a11y/useMediaCaption: user-supplied videos may not include a caption track.
              <video
                src={api.mediaUrl(id, manage ? 'original' : 'video')}
                controlsList={manage ? undefined : 'nodownload'}
                controls
                playsInline
                preload="metadata"
                aria-label={title}
              />
            ) : media?.processingStatus === 'ready' ? (
              <MediaImage id={id} kind="preview" alt={title} />
            ) : (
              media && (
                <Button variant="secondary" onClick={refresh}>
                  Actualizar vista previa
                </Button>
              )
            )}
          </div>
          {previous && (
            <Link
              className={`${styles.iconLink} ${styles.previous}`}
              aria-label="Anterior"
              to={`/library/${previous}`}
              replace
              state={state}
            >
              <Icon name="previous" />
            </Link>
          )}
          {next && (
            <Link
              className={`${styles.iconLink} ${styles.next}`}
              aria-label="Siguiente"
              to={`/library/${next}`}
              replace
              state={state}
            >
              <Icon name="next" />
            </Link>
          )}
          <nav className={styles.stageActions} aria-label="Controles del visor">
            {media?.kind === 'photo' && media.processingStatus === 'ready' && (
              <IconButton
                icon="zoom"
                label={zoom ? 'Restablecer zoom' : 'Ampliar foto'}
                aria-pressed={zoom}
                onClick={() => setZoom(!zoom)}
              />
            )}
            {media && document.fullscreenEnabled && (
              <IconButton
                icon="expand"
                label="Pantalla completa"
                onClick={() => void fullscreen()}
              />
            )}
          </nav>
        </div>
        {panel &&
          details &&
          (compact ? (
            <Dialog
              title={panelTitle}
              sheet
              onClose={() => setPanel(undefined)}
            >
              {reviewControls}
              {details}
            </Dialog>
          ) : (
            <aside className={styles.secondary} aria-label={panelTitle}>
              <div className={styles.infoBar}>
                <h2>{panelTitle}</h2>
                <IconButton
                  icon="close"
                  label={`Cerrar ${panelTitle.toLocaleLowerCase()}`}
                  onClick={() => setPanel(undefined)}
                />
              </div>
              {details}
            </aside>
          ))}
      </div>
    </main>
  );
}

export function MediaViewerPage() {
  const { id } = useParams();
  const { state, search } = useLocation();
  const compare = new URLSearchParams(search).get('compare') === '1';
  const [panel, setPanel] = useState<ViewerPanel>(
    compare ? 'info' : state?.reviewPanel,
  );
  const [tab, setTab] = useState<ViewerTab>('Información');
  return id ? (
    <Viewer
      key={id}
      id={id}
      panel={panel}
      setPanel={setPanel}
      tab={tab}
      setTab={setTab}
    />
  ) : null;
}

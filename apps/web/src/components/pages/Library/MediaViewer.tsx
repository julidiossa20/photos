import type { MediaItem, ReviewState } from '@photos/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAndroidBackButton } from '../../../hooks/useAndroidBackButton';
import { android, api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import { Icon } from '../../core/Icon';
import { IconButton } from '../../core/IconButton';
import { Panel } from '../../core/Panel';
import { AlbumSelection } from './AlbumSelection';
import { MediaActions } from './MediaActions';
import { MediaImage } from './MediaImage';
import { MediaInfo } from './MediaInfo';
import styles from './MediaViewer.module.css';
import { reviewLabels } from './ReviewCenter';
import { SimilarPhotos } from './SimilarPhotos';

const compactQuery = '(max-width: 1023px)';

function Viewer({ id }: { id: string }) {
  const [media, setMedia] = useState<MediaItem>();
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(false);
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [queueEnd, setQueueEnd] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState('');
  const [panel, setPanel] = useState<'info' | 'actions'>();
  const [compact, setCompact] = useState(
    () => globalThis.matchMedia?.(compactQuery).matches ?? false,
  );
  const activeRequest = useRef<AbortController | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const { state } = location;
  const queue = new URLSearchParams(location.search).get('queue') === '1';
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
  const closeViewer = useCallback(() => {
    if (queue) {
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
  }, [fromGallery, navigate, originSearch, galleryItem, state?.scroll, queue]);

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
    load();
    return () => activeRequest.current?.abort();
  }, [load]);

  useEffect(() => {
    if (!queue) return;
    let active = true;
    void api.saveReviewPosition(id).catch((failure) => {
      if (active) setReviewFeedback(errorMessage(failure));
    });
    return () => {
      active = false;
    };
  }, [id, queue]);

  async function advanceReview() {
    const next = await api.nextReview(id);
    if (next.id) navigate(`/library/${next.id}?queue=1`, { replace: true });
    else setQueueEnd(true);
  }

  async function reviewFile(state?: ReviewState) {
    if (!media?.review || reviewBusy) return;
    setReviewBusy(true);
    setReviewFeedback('');
    try {
      if (state) {
        const { items } = await api.updateReview({
          state,
          targets: [{ id, revision: media.review.revision }],
        });
        const status = items[0]?.status;
        if (status === 'conflict' || status === 'unavailable') {
          setReviewFeedback(
            'El archivo cambió o ya no está disponible. Se actualizará el visor.',
          );
          load();
          return;
        }
        setMedia(await api.getMedia(id));
        setReviewFeedback('Revisión guardada.');
      }
      if (queue) await advanceReview();
    } catch (failure) {
      setReviewFeedback(errorMessage(failure));
    } finally {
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

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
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
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeViewer, navigate, next, panel, previous, state, zoom]);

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
      setMedia(await api.editMedia(id, { favorite: !media.favorite }));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setFavoriteBusy(false);
    }
  }

  const title = media?.title ?? media?.originalName ?? 'Visor';
  const panelTitle = panel === 'actions' ? 'Más acciones' : 'Información';
  const details =
    media &&
    (panel === 'info' ? (
      <>
        <MediaInfo item={media} key={`${media.id}:${media.modifiedAt}`} />
        {!media.trashedAt && (
          <Panel>
            <h2>Álbumes</h2>
            <AlbumSelection ids={[id]} mediaId={id} />
          </Panel>
        )}
        {media.kind === 'photo' &&
          !media.trashedAt &&
          media.processingStatus === 'ready' && <SimilarPhotos id={media.id} />}
      </>
    ) : (
      <MediaActions item={media} onChange={setMedia} />
    ));
  return (
    <main className={styles.viewer}>
      <header className={styles.viewerBar}>
        <IconButton
          icon="back"
          label="Volver a la biblioteca"
          onClick={closeViewer}
        />
        <h1 title={title}>{title}</h1>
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
            {!android && (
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
            <IconButton
              icon="more"
              label="Más acciones"
              aria-expanded={panel === 'actions'}
              onClick={() =>
                setPanel(panel === 'actions' ? undefined : 'actions')
              }
            />
          </div>
        )}
      </header>
      {reviewing && media?.review && !media.trashedAt && !media.archived && (
        <section className={styles.reviewBar} aria-label="Revisión del archivo">
          <span>{reviewLabels[media.review.state]}</span>
          {queueEnd ? (
            <>
              <span role="status">No hay más archivos pendientes.</span>
              <Link to="/library?review=deferred">Ver omitidos</Link>
              <Link to="/library/organize">Volver a Organizar</Link>
            </>
          ) : (
            <>
              {media.review.state !== 'reviewed' && (
                <Button
                  disabled={reviewBusy}
                  onClick={() => void reviewFile('reviewed')}
                >
                  {queue ? 'Marcar y seguir' : 'Marcar como revisado'}
                </Button>
              )}
              {media.review.state === 'pending' && (
                <Button
                  variant="secondary"
                  disabled={reviewBusy}
                  onClick={() => void reviewFile('deferred')}
                >
                  Omitir por ahora
                </Button>
              )}
              {!queue && media.review.state !== 'pending' && (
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
          {reviewFeedback && <span role="status">{reviewFeedback}</span>}
        </section>
      )}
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
            {media?.kind === 'video' && !android ? (
              // biome-ignore lint/a11y/useMediaCaption: user-supplied videos may not include a caption track.
              <video
                src={api.mediaUrl(id, 'original')}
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
  return id ? <Viewer key={id} id={id} /> : null;
}

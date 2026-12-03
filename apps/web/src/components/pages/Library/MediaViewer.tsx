import type { MediaItem } from '@photos/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { android, api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import { AlbumSelection } from './AlbumSelection';
import { MediaActions } from './MediaActions';
import { MediaImage } from './MediaImage';
import { MediaInfo } from './MediaInfo';
import styles from './MediaViewer.module.css';
import { SimilarPhotos } from './SimilarPhotos';

function Viewer({ id }: { id: string }) {
  const [media, setMedia] = useState<MediaItem>();
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const { state } = useLocation();
  const navigate = useNavigate();
  const ids: string[] = Array.isArray(state?.ids)
    ? state.ids.filter((value: unknown) => typeof value === 'string')
    : [];
  const position = ids.indexOf(id);
  const previous = position > 0 ? ids[position - 1] : undefined;
  const next = position >= 0 ? ids[position + 1] : undefined;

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
    function onKey(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        (event.target instanceof HTMLElement &&
          event.target.closest(
            'input, textarea, select, video, [contenteditable]',
          ))
      )
        return;
      const target =
        event.key === 'ArrowLeft'
          ? previous
          : event.key === 'ArrowRight'
            ? next
            : undefined;
      if (target) {
        event.preventDefault();
        navigate(`/library/${encodeURIComponent(target)}`, { state });
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, previous, next, state]);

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

  const title = media?.title ?? media?.originalName ?? 'Visor';
  return (
    <>
      <PageHeading
        title={title}
        actions={
          <ButtonLink to="/library" variant="secondary">
            Volver a la biblioteca
          </ButtonLink>
        }
      />
      {error && <Feedback error>{error}</Feedback>}
      {!media &&
        (error ? (
          <Button onClick={refresh}>Reintentar</Button>
        ) : (
          <Feedback>Cargando archivo…</Feedback>
        ))}
      {media && (
        <div className={styles.viewer}>
          <div className={styles.primary}>
            <div
              className={zoom ? `${styles.stage} ${styles.zoom}` : styles.stage}
              ref={frame}
            >
              {media.kind === 'video' && !android ? (
                // biome-ignore lint/a11y/useMediaCaption: user-supplied videos may not include a caption track.
                <video
                  src={api.mediaUrl(id, 'original')}
                  controls
                  playsInline
                  preload="metadata"
                  aria-label={title}
                />
              ) : media.processingStatus === 'ready' ? (
                <MediaImage id={id} kind="preview" alt={title} />
              ) : (
                <span>Vista previa pendiente</span>
              )}
            </div>
            <nav aria-label="Controles del visor" className={styles.controls}>
              {previous && (
                <Link to={`/library/${previous}`} state={state}>
                  Anterior
                </Link>
              )}
              {next && (
                <Link to={`/library/${next}`} state={state}>
                  Siguiente
                </Link>
              )}
              {media.kind === 'photo' && media.processingStatus === 'ready' && (
                <Button
                  variant="secondary"
                  type="button"
                  aria-pressed={zoom}
                  onClick={() => setZoom(!zoom)}
                >
                  {zoom ? 'Restablecer zoom' : 'Ampliar foto'}
                </Button>
              )}
              {document.fullscreenEnabled && (
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => void fullscreen()}
                >
                  Pantalla completa
                </Button>
              )}
              {media.processingStatus !== 'ready' && media.kind === 'photo' && (
                <Button variant="secondary" onClick={refresh}>
                  Actualizar vista
                </Button>
              )}
              {!android && (
                <a
                  href={api.mediaUrl(id, 'original')}
                  download={media.originalName}
                >
                  Descargar original
                </a>
              )}
            </nav>
          </div>
          <div className={styles.secondary}>
            <MediaInfo item={media} key={`${media.id}:${media.modifiedAt}`} />
            {!media.trashedAt && (
              <Panel>
                <h2>Álbumes</h2>
                <AlbumSelection ids={[id]} mediaId={id} />
              </Panel>
            )}
            {media.kind === 'photo' &&
              !media.trashedAt &&
              media.processingStatus === 'ready' && (
                <SimilarPhotos id={media.id} />
              )}
            <MediaActions item={media} onChange={setMedia} />
          </div>
        </div>
      )}
    </>
  );
}

export function MediaViewerPage() {
  const { id } = useParams();
  return id ? <Viewer key={id} id={id} /> : null;
}

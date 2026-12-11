import { useEffect, useState } from 'react';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import { Icon } from '../../core/Icon';
import styles from './LibraryUpload.module.css';

type PreviewProps = {
  title: string;
  kind: 'photo' | 'video';
  thumbnail: string;
  preview: string;
};

export function FamilyPreview(props: PreviewProps) {
  return <Preview key={`${props.thumbnail}:${props.preview}`} {...props} />;
}

function Preview({ title, kind, thumbnail, preview }: PreviewProps) {
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [videoAttempt, setVideoAttempt] = useState(0);
  useEffect(() => {
    if (!unavailable || attempt >= 2) return;
    const timer = window.setTimeout(
      () => {
        setAttempt(attempt + 1);
        setUnavailable(false);
      },
      4000 * (attempt + 1),
    );
    return () => window.clearTimeout(timer);
  }, [attempt, unavailable]);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState(false);
  return (
    <>
      {!unavailable ? (
        <button
          type="button"
          className={styles.previewButton}
          aria-label={`Abrir vista previa de ${title}`}
          onClick={() => {
            setError(false);
            setOpened(true);
          }}
        >
          <img
            key={attempt}
            src={thumbnail}
            alt=""
            loading="lazy"
            onError={() => setUnavailable(true)}
          />
          {kind === 'video' && (
            <span>
              <Icon name="play" />
            </span>
          )}
        </button>
      ) : (
        <div className={styles.previewUnavailable}>
          <p>Vista previa no disponible</p>
          <Button
            variant="subtle"
            onClick={() => {
              setAttempt(0);
              setUnavailable(false);
            }}
          >
            Reintentar miniatura
          </Button>
        </div>
      )}
      {opened && (
        <Dialog title={title} onClose={() => setOpened(false)}>
          {error ? (
            <Feedback error>
              La vista previa no está disponible.
              <Button
                variant="subtle"
                onClick={() => {
                  setVideoAttempt(videoAttempt + 1);
                  setError(false);
                }}
              >
                Reintentar
              </Button>
            </Feedback>
          ) : kind === 'video' ? (
            // biome-ignore lint/a11y/useMediaCaption: user-supplied videos may not include a caption track.
            <video
              key={videoAttempt}
              className={styles.previewFull}
              controls
              preload="metadata"
              aria-label={title}
              onError={() => setError(true)}
            >
              <source
                src={preview}
                type="video/mp4"
                onError={() => setError(true)}
              />
            </video>
          ) : (
            <img
              className={styles.previewFull}
              src={preview}
              alt={title}
              onError={() => setError(true)}
            />
          )}
          <div className={styles.actions}>
            <Button variant="secondary" onClick={() => setOpened(false)}>
              Cerrar vista previa
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

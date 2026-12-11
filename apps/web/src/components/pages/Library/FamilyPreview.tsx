import { useState } from 'react';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import { Icon } from '../../core/Icon';
import styles from './LibraryUpload.module.css';

export function FamilyPreview({
  title,
  kind,
  thumbnail,
  preview,
}: {
  title: string;
  kind: 'photo' | 'video';
  thumbnail: string;
  preview: string;
}) {
  const [unavailable, setUnavailable] = useState(false);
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
        <p className={styles.previewUnavailable}>Vista previa no disponible</p>
      )}
      {opened && (
        <Dialog title={title} onClose={() => setOpened(false)}>
          {error ? (
            <Feedback error>La vista previa ya no está disponible.</Feedback>
          ) : kind === 'video' ? (
            // biome-ignore lint/a11y/useMediaCaption: user-supplied videos may not include a caption track.
            <video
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

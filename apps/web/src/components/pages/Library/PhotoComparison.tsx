import type { MediaItem, PhotoReference } from '@photos/shared';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import { formatPartialCapture } from './captureDate';
import { MediaImage } from './MediaImage';
import styles from './SimilarPhotos.module.css';

const dateFormat = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'medium',
});
const sizeFormat = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });

function PhotoDetails({ item }: { item: MediaItem }) {
  const title = item.title ?? item.originalName;
  const camera = [item.camera?.make, item.camera?.model]
    .filter(Boolean)
    .join(' ');
  const capture = item.partialCapture
    ? formatPartialCapture(item.partialCapture)
    : (item.localTime?.replace('T', ' ') ??
      (item.capturedAt
        ? dateFormat.format(new Date(item.capturedAt))
        : 'Sin fecha'));
  return (
    <figure className={styles.photo}>
      <MediaImage id={item.id} kind="preview" alt={title} />
      <figcaption>{title}</figcaption>
      <dl>
        <dt>Resolución</dt>
        <dd>
          {item.width && item.height
            ? `${item.width} × ${item.height} px`
            : 'Sin datos'}
        </dd>
        <dt>Tamaño</dt>
        <dd>{sizeFormat.format(item.size / 1024)} KiB</dd>
        <dt>Archivo</dt>
        <dd>
          {item.originalName} · {item.mime}
        </dd>
        <dt>Captura</dt>
        <dd>{capture}</dd>
        <dt>Cámara</dt>
        <dd>{camera || 'Sin datos'}</dd>
        {item.description && (
          <>
            <dt>Descripción</dt>
            <dd>{item.description}</dd>
          </>
        )}
      </dl>
    </figure>
  );
}

export function PhotoComparison({
  reference,
  candidate,
  onClose,
}: {
  reference: MediaItem;
  candidate: PhotoReference;
  onClose(): void;
}) {
  const [item, setItem] = useState<MediaItem>();
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    void api.getMedia(candidate.id, request.signal).then(
      (value) => {
        if (request.signal.aborted) return;
        if (value.trashedAt) setError('La foto está en Papelera.');
        else setItem(value);
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [candidate.id]);

  return (
    <Dialog title="Comparar fotos" onClose={onClose} wide>
      <div className={styles.comparison}>
        <PhotoDetails item={reference} />
        {item ? (
          <PhotoDetails item={item} />
        ) : error ? (
          <Feedback error>{error}</Feedback>
        ) : (
          <Feedback>Cargando foto…</Feedback>
        )}
      </div>
    </Dialog>
  );
}

import type { MediaItem, MediaLocation } from '@photos/shared';
import { useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './MediaViewer.module.css';

const localDate = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});
const instantDate = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const conflictLabels = {
  capturedAt: 'fecha de captura',
  location: 'ubicación',
  description: 'descripción',
};

export function MediaInfo({ item }: { item: MediaItem }) {
  const [location, setLocation] = useState<MediaLocation | null>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const date = item.localTime
    ? localDate.format(new Date(`${item.localTime}Z`))
    : item.capturedAt
      ? instantDate.format(new Date(item.capturedAt))
      : 'Fecha desconocida';
  const camera = [item.camera?.make, item.camera?.model]
    .filter(Boolean)
    .join(' ');

  async function showLocation() {
    setLoading(true);
    setError('');
    try {
      setLocation(await api.getMediaLocation(item.id));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Panel>
      <h2>Datos del archivo</h2>
      {item.description && <p>{item.description}</p>}
      {item.conflicts.length > 0 && (
        <Feedback>
          Las fuentes difieren en:{' '}
          {item.conflicts.map((field) => conflictLabels[field]).join(', ')}.
        </Feedback>
      )}
      <dl className={styles.metadata}>
        <dt>Captura</dt>
        <dd>{date}</dd>
        {item.captureSource && (
          <>
            <dt>Procedencia</dt>
            <dd>
              {item.captureSource.startsWith('takeout')
                ? 'Google Takeout'
                : item.captureSource === 'user'
                  ? 'Editado manualmente'
                  : item.captureSource.toUpperCase()}
            </dd>
          </>
        )}
        <dt>Archivo</dt>
        <dd>{item.originalName}</dd>
        <dt>Tamaño</dt>
        <dd>
          {new Intl.NumberFormat('es', { maximumFractionDigits: 1 }).format(
            item.size / 1024,
          )}{' '}
          KiB
        </dd>
        {item.width !== null && item.height !== null && (
          <>
            <dt>Dimensiones</dt>
            <dd>
              {item.width} × {item.height}
            </dd>
          </>
        )}
        {item.durationSeconds !== null && (
          <>
            <dt>Duración</dt>
            <dd>{item.durationSeconds.toFixed(1)} s</dd>
          </>
        )}
        {camera && (
          <>
            <dt>Cámara</dt>
            <dd>{camera}</dd>
          </>
        )}
        {location && (
          <>
            <dt>Coordenadas</dt>
            <dd>
              {location.latitude.toFixed(6)}, {location.longitude.toFixed(6)}
            </dd>
          </>
        )}
      </dl>
      {error && <Feedback error>{error}</Feedback>}
      {item.hasLocation && location === undefined && (
        <Button
          type="button"
          variant="secondary"
          disabled={loading}
          onClick={() => void showLocation()}
        >
          {loading ? 'Cargando ubicación…' : 'Mostrar ubicación'}
        </Button>
      )}
    </Panel>
  );
}

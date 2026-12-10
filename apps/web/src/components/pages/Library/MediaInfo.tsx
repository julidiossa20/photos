import type {
  MediaItem,
  MediaLocation,
  MediaOrganization,
} from '@photos/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
import { formatPartialCapture } from './captureDate';
import styles from './MediaViewer.module.css';
import { metadataLabels } from './MetadataEditor';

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
  const [organization, setOrganization] = useState<MediaOrganization>();
  const [organizationError, setOrganizationError] = useState('');
  const [retry, setRetry] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry restarts the failed request for this item.
  useEffect(() => {
    const request = new AbortController();
    void api.mediaOrganization(item.id, request.signal).then(
      (data) => {
        if (!request.signal.aborted) {
          setOrganization(data);
          setOrganizationError('');
        }
      },
      (failure) => {
        if (!request.signal.aborted)
          setOrganizationError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [item.id, retry]);
  const date = item.partialCapture
    ? formatPartialCapture(item.partialCapture)
    : item.localTime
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
      <HelpLink
        article="library"
        section="ver-reproducir-y-descargar"
        topic="el visor"
      />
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
              {item.kind === 'photo' && !item.archived && !item.trashedAt && (
                <ButtonLink
                  to="/library/places"
                  state={{ mediaLocation: location }}
                  variant="subtle"
                >
                  Ver en Lugares
                </ButtonLink>
              )}
            </dd>
          </>
        )}
      </dl>
      <h3>Etiquetas</h3>
      {organizationError ? (
        <Feedback error>
          {organizationError}{' '}
          <Button variant="secondary" onClick={() => setRetry(retry + 1)}>
            Reintentar
          </Button>
        </Feedback>
      ) : organization ? (
        organization.tags.length ? (
          <ul>
            {organization.tags.map(({ id, name }) => (
              <li key={id}>
                <Link to={`/library?tag=${id}`}>{name}</Link>
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin etiquetas</p>
        )
      ) : (
        <p role="status">Cargando etiquetas…</p>
      )}
      {organization && organization.history.length > 0 && (
        <details>
          <summary>Historial de cambios</summary>
          <ul>
            {organization.history.map((event) => (
              <li key={event.id}>
                <time dateTime={event.changedAt}>
                  {instantDate.format(new Date(event.changedAt))}
                </time>
                {' · '}
                {event.fields
                  .map((field) => metadataLabels[field] ?? field)
                  .join(', ')}
                {event.mode === 'batch' && ' · Edición masiva'}
              </li>
            ))}
          </ul>
        </details>
      )}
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

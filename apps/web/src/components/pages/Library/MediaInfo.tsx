import type {
  MediaItem,
  MediaLocation,
  MediaOrganization,
} from '@photos/shared';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
import { formatPartialCapture } from './captureDate';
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
  const locationRequest = useRef<AbortController>(undefined);
  useEffect(() => () => locationRequest.current?.abort(), []);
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
    const request = new AbortController();
    locationRequest.current?.abort();
    locationRequest.current = request;
    setLoading(true);
    setError('');
    try {
      const location = await api.getMediaLocation(item.id, request.signal);
      if (!request.signal.aborted) setLocation(location);
    } catch (failure) {
      if (!request.signal.aborted) setError(errorMessage(failure));
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }

  const offset = item.captureOffsetMinutes;
  const zone =
    offset == null
      ? null
      : `UTC${offset >= 0 ? '+' : '−'}${String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')}:${String(Math.abs(offset) % 60).padStart(2, '0')}`;
  const technical = item.technical;
  const advanced = technical
    ? [
        ['ISO', technical.iso],
        ['Exposición (s)', technical.exposureSeconds],
        ['Apertura', technical.aperture],
        ['Códec', technical.codec],
      ].filter(([, value]) => value != null)
    : [];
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
        <dd>
          {date}
          {zone && ` · ${zone}`}
        </dd>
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
        <dt>Formato</dt>
        <dd>{item.mime.split('/')[1]?.toUpperCase()}</dd>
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
        {item.orientation != null && item.orientation !== 1 && (
          <>
            <dt>Orientación EXIF</dt>
            <dd>{item.orientation}</dd>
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
      {!!advanced.length && (
        <details>
          <summary>Detalles técnicos</summary>
          <dl className={styles.metadata}>
            {advanced.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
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

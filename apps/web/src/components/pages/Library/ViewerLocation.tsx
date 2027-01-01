import {
  type MediaItem,
  type MediaLocation,
  type MediaUpdate,
  wrapLongitude,
} from '@photos/shared';
import { useFormErrors } from '@photos/ui/useFormErrors';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { android, api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import type { MapCommand } from './MapCanvas';
import styles from './MediaViewer.module.css';
import { useMapColor } from './useMapColor';

const MapCanvas = lazy(() => import('./MapCanvas'));
const PlaceSearch = lazy(async () => ({
  default: (await import('./PlaceSearch')).PlaceSearch,
}));
type Details = Awaited<ReturnType<typeof api.mapLocation>>;
type Preferences = Awaited<ReturnType<typeof api.mapSettings>>;
const defaultCamera = { longitude: 0, latitude: 8, zoom: 1 };
const locationArea = (point: MediaLocation) =>
  [
    wrapLongitude(point.longitude - 0.02),
    Math.max(-90, point.latitude - 0.02),
    wrapLongitude(point.longitude + 0.02),
    Math.min(90, point.latitude + 0.02),
  ].join(',');
const sources: Record<string, string> = {
  user: 'Ajuste manual',
  exif: 'GPS del archivo (EXIF)',
  quicktime: 'GPS del vídeo',
  'takeout.geoDataExif': 'GPS original conservado por Google Takeout',
  'takeout.geoData': 'Ubicación de Google Fotos',
};

export function ViewerLocation({
  item,
  manage,
  onChange,
}: {
  item: MediaItem;
  manage: boolean;
  onChange(item: MediaItem): void;
}) {
  const [locationResponse, setLocationResponse] = useState<{
    id: string;
    revision: number;
    value?: Details;
    error?: string;
  }>();
  const response =
    locationResponse?.id === item.id &&
    locationResponse.revision === item.revision
      ? locationResponse
      : undefined;
  const detail = response?.value;
  const [settings, setSettings] = useState<Preferences>();
  const [error, setError] = useState('');
  const [show, setShow] = useState(true);
  const [editingId, setEditingId] = useState<string>();
  const color = useMapColor();
  const id = item.id;
  const editing = editingId === id;
  const load = item.hasLocation || manage;
  useEffect(() => {
    if (!load) return;
    const request = new AbortController();
    void api.mapLocation(id, request.signal).then(
      (value) => {
        if (!request.signal.aborted)
          setLocationResponse({ id, revision: item.revision, value });
      },
      (failure) => {
        if (!request.signal.aborted)
          setLocationResponse({
            id,
            revision: item.revision,
            error: errorMessage(failure),
          });
      },
    );
    return () => request.abort();
  }, [id, load, item.revision]);
  useEffect(() => {
    if ((!show || !detail?.location) && !editing) return;
    const active = new AbortController();
    void api.mapSettings(active.signal).then(
      (value) => {
        if (!active.signal.aborted) setSettings(value);
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, [detail?.location, editing, show]);
  if (!load) return null;
  const location = detail?.location;
  const label = detail?.label;
  const external =
    !android && settings?.allowTiles && settings.tiles === 'openfreemap';
  const layer =
    settings && settings.theme !== 'system' ? settings.theme : color;
  return (
    <section className={styles.locationPanel} aria-label="Ubicación">
      <h3>Ubicación</h3>
      {(response?.error || error) && (
        <Feedback error>{response?.error || error}</Feedback>
      )}
      {!detail && !response?.error && <Feedback>Buscando ubicación…</Feedback>}
      {detail && !location && <p>Este recuerdo no tiene ubicación.</p>}
      {location && (
        <>
          <p>
            <strong>
              {label?.name ??
                label?.locality ??
                label?.municipality ??
                label?.region ??
                label?.country ??
                'Ubicación guardada'}
            </strong>
          </p>
          {label && (
            <p>
              {[
                ...new Set(
                  [
                    label.locality,
                    label.municipality,
                    label.province,
                    label.region,
                    label.country,
                  ].filter((part) => part && part !== label.name),
                ),
              ].join(' · ')}
            </p>
          )}
          {label?.street && (
            <p>
              Dirección aproximada ·{' '}
              {[label.street, label.houseNumber].filter(Boolean).join(' ')}
            </p>
          )}
          {show && (
            <Suspense fallback={<Feedback>Cargando mapa…</Feedback>}>
              <MapCanvas
                key={`${location.longitude}:${location.latitude}`}
                initial={{ ...location, zoom: external ? 15 : 7 }}
                pin={location}
                compact
                external={Boolean(external)}
                layer={layer}
              />
            </Suspense>
          )}
          <div className={styles.locationActions}>
            <Button
              variant="secondary"
              aria-expanded={show}
              onClick={() => setShow(!show)}
            >
              {show ? 'Ocultar mapa' : 'Mostrar mapa'}
            </Button>
            <ButtonLink
              variant="subtle"
              to="/library/places"
              state={{ mediaLocation: location }}
            >
              Ver en Lugares
            </ButtonLink>
            <ButtonLink
              variant="subtle"
              to={`/library?${new URLSearchParams({ area: locationArea(location), search: '1' })}`}
            >
              Explorar recuerdos de este lugar
            </ButtonLink>
          </div>
          <details>
            <summary>Coordenadas y fuente</summary>
            <p>{sources[location.source] ?? 'Fuente desconocida'}</p>
            <p>
              {location.latitude}, {location.longitude}
            </p>
            {label && (
              <p>
                {label.source === 'photon' ? 'Photon' : 'Natural Earth'} ·{' '}
                {label.source === 'natural-earth'
                  ? label.precision === 'nearby-city'
                    ? 'Ciudad cercana'
                    : 'País aproximado'
                  : 'Ubicación aproximada'}{' '}
                · {new Date(label.resolvedAt).toLocaleDateString('es')}
              </p>
            )}
            {!!detail?.candidates?.length && (
              <ul>
                {detail.candidates.map((candidate) => (
                  <li key={JSON.stringify(candidate)}>
                    {sources[candidate.source] ?? 'Fuente desconocida'} ·{' '}
                    {candidate.latitude}, {candidate.longitude}
                  </li>
                ))}
              </ul>
            )}
            {external && (
              <a
                target="_blank"
                rel="noreferrer"
                href={`https://www.openstreetmap.org/#map=13/${location.latitude.toFixed(2)}/${location.longitude.toFixed(2)}`}
              >
                Abrir la zona aproximada en OpenStreetMap
              </a>
            )}
          </details>
        </>
      )}
      {manage && detail && !item.trashedAt && (
        <Button variant="secondary" onClick={() => setEditingId(id)}>
          {location ? 'Editar ubicación' : 'Añadir ubicación'}
        </Button>
      )}
      {editing && detail && (
        <LocationEditor
          id={id}
          detail={detail}
          settings={settings}
          onClose={() => setEditingId(undefined)}
          onSaved={(value) => {
            setEditingId(undefined);
            onChange(value);
          }}
        />
      )}
    </section>
  );
}

function LocationEditor({
  id,
  detail,
  settings,
  onClose,
  onSaved,
}: {
  id: string;
  detail: Details;
  settings?: Preferences;
  onClose(): void;
  onSaved(item: MediaItem): void;
}) {
  const [point, setPoint] = useState<MediaLocation | null>(detail.location);
  const [command, setCommand] = useState<MapCommand>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const formErrors = useFormErrors();
  const formRef = useRef<HTMLFormElement>(null);
  const color = useMapColor();
  const request = useRef<AbortController>(undefined);
  useEffect(() => () => request.current?.abort(), []);

  async function save(change: MediaUpdate) {
    const active = new AbortController();
    request.current = active;
    setBusy(true);
    setError('');
    formErrors.clear();
    try {
      const result = await api.editMedia(
        id,
        { ...change, revision: detail.revision },
        active.signal,
      );
      if (!active.signal.aborted) onSaved(result);
    } catch (failure) {
      if (!active.signal.aborted)
        setError(
          formErrors.show(formRef.current, failure) ?? errorMessage(failure),
        );
    } finally {
      if (!active.signal.aborted) setBusy(false);
    }
  }
  const external =
    !android && settings?.tiles === 'openfreemap' && settings.allowTiles;
  return (
    <Dialog
      wide
      title="Editar ubicación"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <p>
        Busca un lugar o arrastra el marcador. Photos conservará el original.
      </p>
      <Suspense fallback={<Feedback>Cargando buscador…</Feedback>}>
        <PlaceSearch
          compact
          addresses={Boolean(
            settings?.photonConfigured && settings.allowGeocoding,
          )}
          onPick={(value) => {
            setPoint({
              latitude: value.latitude,
              longitude: value.longitude,
              altitude: null,
            });
            setCommand({ camera: value });
          }}
        />
      </Suspense>
      <Suspense fallback={<Feedback>Cargando mapa…</Feedback>}>
        <MapCanvas
          compact
          initial={point ? { ...point, zoom: 15 } : defaultCamera}
          pin={point ?? undefined}
          command={command}
          layer={color}
          external={Boolean(external)}
          onPin={(value) => setPoint({ ...value, altitude: null })}
        />
      </Suspense>
      <form
        ref={formRef}
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const latitude = Number(fields.get('latitude'));
          const longitude = Number(fields.get('longitude'));
          if (
            Number.isFinite(latitude) &&
            Number.isFinite(longitude) &&
            Math.abs(latitude) <= 90 &&
            Math.abs(longitude) <= 180
          )
            void save({
              location: {
                latitude,
                longitude,
                altitude: point?.altitude ?? null,
              },
            });
        }}
      >
        <div
          className={styles.locationActions}
          key={point ? `${point.latitude}:${point.longitude}` : 'empty'}
        >
          <label>
            Latitud
            <input
              name="latitude"
              type="number"
              step="any"
              min={-90}
              max={90}
              required
              defaultValue={point?.latitude}
            />
          </label>
          <label>
            Longitud
            <input
              name="longitude"
              type="number"
              step="any"
              min={-180}
              max={180}
              required
              defaultValue={point?.longitude}
            />
          </label>
        </div>
        {formErrors.summary}
        {error && <Feedback error>{error}</Feedback>}
        <div className={styles.locationActions}>
          <Button type="submit" disabled={busy}>
            Guardar ubicación
          </Button>
          {detail.original &&
            (detail.original.source !== detail.location?.source ||
              detail.original.latitude !== detail.location.latitude ||
              detail.original.longitude !== detail.location.longitude ||
              detail.original.altitude !== detail.location.altitude) && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void save({ restoreLocation: true })}
              >
                Recuperar GPS original
              </Button>
            )}
        </div>
      </form>
    </Dialog>
  );
}

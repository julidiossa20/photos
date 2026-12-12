import type { MediaItem, MediaLocation, MediaUpdate } from '@photos/shared';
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
    Math.max(-180, point.longitude - 0.02),
    Math.max(-90, point.latitude - 0.02),
    Math.min(180, point.longitude + 0.02),
    Math.min(90, point.latitude + 0.02),
  ].join(',');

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
    revision: number;
    value: Details;
  }>();
  const detail =
    locationResponse?.revision === item.revision
      ? locationResponse.value
      : undefined;
  const [settings, setSettings] = useState<Preferences>();
  const [error, setError] = useState('');
  const [show, setShow] = useState(true);
  const [editing, setEditing] = useState(false);
  const color = useMapColor();
  const id = item.id;
  const load = item.hasLocation || manage;
  useEffect(() => {
    if (!load) return;
    const request = new AbortController();
    void api.mapLocation(id, request.signal).then(
      (value) => {
        if (!request.signal.aborted)
          setLocationResponse({ revision: item.revision, value });
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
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
      {error && <Feedback error>{error}</Feedback>}
      {!detail && !error && <Feedback>Buscando ubicación…</Feedback>}
      {detail && !location && <p>Este recuerdo no tiene ubicación.</p>}
      {location && (
        <>
          <p>
            <strong>
              {label?.name ?? label?.municipality ?? 'Ubicación guardada'}
            </strong>
          </p>
          {label && (
            <p>
              {[
                ...new Set(
                  [label.municipality, label.region, label.country].filter(
                    (part) => part && part !== label.name,
                  ),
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
            <p>
              {location.source === 'user'
                ? 'Marcador ajustado manualmente'
                : 'Coordenadas del archivo'}
            </p>
            <p>
              {location.latitude.toFixed(6)}, {location.longitude.toFixed(6)}
            </p>
            {label && (
              <p>
                {label.source === 'photon' ? 'Photon' : 'Natural Earth'} ·{' '}
                {label.source === 'natural-earth'
                  ? label.precision === 'nearby-city'
                    ? 'Ciudad cercana'
                    : 'País aproximado'
                  : (label.precision ?? 'Precisión desconocida')}{' '}
                · {new Date(label.resolvedAt).toLocaleDateString('es')}
              </p>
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
        <Button variant="secondary" onClick={() => setEditing(true)}>
          {location ? 'Editar ubicación' : 'Añadir ubicación'}
        </Button>
      )}
      {editing && detail && (
        <LocationEditor
          id={id}
          detail={detail}
          settings={settings}
          onClose={() => setEditing(false)}
          onSaved={(value) => {
            setEditing(false);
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
  const color = useMapColor();
  const request = useRef<AbortController>(undefined);
  useEffect(() => () => request.current?.abort(), []);

  async function save(change: MediaUpdate) {
    const active = new AbortController();
    request.current = active;
    setBusy(true);
    setError('');
    try {
      const result = await api.editMedia(
        id,
        { ...change, revision: detail.revision },
        active.signal,
      );
      if (!active.signal.aborted) onSaved(result);
    } catch (failure) {
      if (!active.signal.aborted) setError(errorMessage(failure));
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
        {error && <Feedback error>{error}</Feedback>}
        <div className={styles.locationActions}>
          <Button type="submit" disabled={busy}>
            Guardar ubicación
          </Button>
          {detail.original && detail.location?.source === 'user' && (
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

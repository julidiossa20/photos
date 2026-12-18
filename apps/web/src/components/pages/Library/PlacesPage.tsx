import {
  type MediaBounds,
  type MediaSearch,
  type PhotoPlace,
  parseMediaArea,
  wrapLongitude,
} from '@photos/shared';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  android,
  api,
  canManageLibrary,
  errorMessage,
} from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { HelpLink } from '../Help/HelpLink';
import { GpsAudit } from './GpsAudit';
import type { MapCamera, MapCommand } from './MapCanvas';
import { MapSettingsDialog } from './MapSettingsDialog';
import { MediaImage } from './MediaImage';
import { PlaceSearch } from './PlaceSearch';
import { PlacesGallery } from './PlacesGallery';
import styles from './PlacesPage.module.css';
import { useMapColor } from './useMapColor';

const MapCanvas = lazy(() => import('./MapCanvas'));
const world = '-180,-90,180,90';
const globalCamera = { longitude: 0, latitude: 8, zoom: 0.8 };
const fmt = new Intl.NumberFormat('es');

function initialView(
  params: URLSearchParams,
  point?: { longitude?: unknown; latitude?: unknown },
): MapCamera {
  const saved = params.get('camera')?.split(',').map(Number);
  const [longitude, latitude, zoom] = saved ?? [];
  if (
    longitude !== undefined &&
    latitude !== undefined &&
    zoom !== undefined &&
    Math.abs(longitude) <= 180 &&
    Math.abs(latitude) <= 90 &&
    zoom >= -1 &&
    zoom <= 20
  )
    return { longitude, latitude, zoom };
  if (
    typeof point?.longitude === 'number' &&
    typeof point.latitude === 'number' &&
    Math.abs(point.longitude) <= 180 &&
    Math.abs(point.latitude) <= 90
  )
    return { longitude: point.longitude, latitude: point.latitude, zoom: 15 };
  const region = parseMediaArea(params.get('area') ?? '');
  if (!region)
    return window.matchMedia?.('(max-width: 760px)').matches
      ? { ...globalCamera, longitude: -20, zoom: 0 }
      : globalCamera;
  const [west, south, east, north] = region;
  const width = east - west + (east < west ? 360 : 0);
  return {
    longitude: wrapLongitude(west + width / 2),
    latitude: (south + north) / 2,
    zoom: Math.min(20, Math.log2(360 / Math.max(width, north - south))),
  };
}

export default function PlacesPage() {
  const { state, pathname } = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [initial] = useState(() => initialView(params, state?.mediaLocation));
  const [area, setArea] = useState(params.get('area') ?? world);
  const [command, setCommand] = useState<MapCommand>();
  const [camera, setCamera] = useState(initial);
  const [selected, setSelected] = useState<PhotoPlace>();
  const [groups, setGroups] = useState<{ key: string; items: PhotoPlace[] }>();
  const [title, setTitle] = useState(params.get('lugar') ?? '');
  const [expanded, setExpanded] = useState(
    () => !window.matchMedia?.('(max-width: 760px)').matches,
  );
  const [settingsResponse, setSettings] = useState<{
    revision: number;
    value: Awaited<ReturnType<typeof api.mapSettings>>;
  }>();
  const [configure, setConfigure] = useState(false);
  const [configurationRevision, setConfigurationRevision] = useState(0);
  const settings =
    settingsResponse?.revision === configurationRevision
      ? settingsResponse.value
      : undefined;
  const [settingsError, setSettingsError] = useState('');
  const [layer, setLayer] = useState<'streets' | 'light' | 'dark' | 'system'>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [folders, setFolders] = useState<{ id: string; name: string }[]>([]);
  const [geographicPath, setGeographicPath] = useState<string[]>([]);
  const [hierarchy, setHierarchy] =
    useState<Awaited<ReturnType<typeof api.geographicHierarchy>>>();
  const [hierarchyOpen, setHierarchyOpen] = useState(false);
  const [hierarchyError, setHierarchyError] = useState('');
  const kind = params.get('kind');
  const from = params.get('from') ?? undefined;
  const to = params.get('to') ?? undefined;
  const folder = params.get('geoFolder') ?? undefined;
  const filters = useMemo<MediaSearch>(
    () => ({
      ...(kind === 'photo' || kind === 'video' ? { kind } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(folder ? { geoFolder: folder } : {}),
    }),
    [from, to, folder, kind],
  );
  const key = JSON.stringify([area, filters, retry]);
  const visible = groups?.key === key ? groups.items : undefined;
  const addresses =
    settings?.geocoder === 'photon' &&
    settings.photonConfigured &&
    settings.allowGeocoding;
  const external =
    !android && settings?.tiles === 'openfreemap' && settings.allowTiles;
  const theme = settings?.theme;
  const systemColor = useMapColor();
  const availableLayer = layer === 'streets' && !external ? undefined : layer;
  const style =
    availableLayer === 'system'
      ? systemColor
      : (availableLayer ?? (theme && theme !== 'system' ? theme : systemColor));

  useEffect(() => {
    const request = new AbortController();
    void api.mapSettings(request.signal).then(
      (value) => {
        if (!request.signal.aborted) {
          setSettings({ revision: configurationRevision, value });
          setSettingsError('');
        }
      },
      (failure) => {
        if (!request.signal.aborted) setSettingsError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [configurationRevision]);
  useEffect(() => {
    const request = new AbortController();
    void api
      .listOrganization({ kind: 'folder', parentOnly: '1' }, request.signal)
      .then(
        (page) => {
          if (!request.signal.aborted)
            setFolders(page.items.filter(({ kind }) => kind === 'folder'));
        },
        (failure) => {
          if (!request.signal.aborted) setSettingsError(errorMessage(failure));
        },
      );
    return () => request.abort();
  }, []);
  useEffect(() => {
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      void api.listPhotoPlaces(area, request.signal, filters).then(
        (items) => {
          if (!request.signal.aborted) setGroups({ key, items });
        },
        (failure) => {
          if (!request.signal.aborted) setError(errorMessage(failure));
        },
      );
    }, 140);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [area, filters, key]);
  useEffect(() => {
    if (!hierarchyOpen) return;
    const request = new AbortController();
    void api.geographicHierarchy(geographicPath, filters, request.signal).then(
      (data) => {
        if (!request.signal.aborted) setHierarchy(data);
      },
      (failure) => {
        if (!request.signal.aborted) setHierarchyError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [filters, geographicPath, hierarchyOpen]);

  function onView(bounds: MediaBounds, next: MapCamera) {
    // The map can report a final frame while the next route is loading.
    if (window.location.pathname !== pathname) return;
    const coordinates = bounds.join(',');
    if (!parseMediaArea(coordinates)) return;
    setCamera(next);
    if (coordinates === area) return;
    setArea(coordinates);
    setSelected(undefined);
    setError('');
    setParams(
      (previous) => {
        const copy = new URLSearchParams(previous);
        copy.set(
          'camera',
          [next.longitude, next.latitude, next.zoom]
            .map((n) => n.toFixed(5))
            .join(','),
        );
        copy.set('area', coordinates);
        return copy;
      },
      { replace: true },
    );
  }

  function context(name: string) {
    if (window.location.pathname !== pathname) return;
    setTitle(name);
    setParams(
      (previous) => {
        const copy = new URLSearchParams(previous);
        if (name) copy.set('lugar', name);
        else copy.delete('lugar');
        return copy;
      },
      { replace: true },
    );
  }

  async function fit() {
    setError('');
    try {
      const bounds = await api.geographicBounds(filters);
      if (bounds) {
        context('');
        setCommand({ bounds });
      } else
        setError(
          'No hay recuerdos con ubicación que coincidan con los filtros.',
        );
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  const total = visible?.reduce((result, group) => result + group.count, 0);
  const galleryArea = selected?.area ?? area;
  const returnTo = `${pathname}?${params}`;
  return (
    <div className={styles.page}>
      <PageHeading
        title="Lugares"
        actions={
          <>
            {canManageLibrary() && settings && (
              <Button variant="secondary" onClick={() => setConfigure(true)}>
                {external ? 'Mapas y ubicaciones' : 'Activar mapa detallado'}
              </Button>
            )}
            <HelpLink article="places" topic="Lugares" />
          </>
        }
      />
      <div className={styles.toolPanel}>
        <PlaceSearch
          addresses={Boolean(addresses)}
          onPick={(value) => {
            context(value.name);
            setCommand({ camera: value });
          }}
        />
        <Button variant="secondary" onClick={() => void fit()}>
          Encuadrar recuerdos
        </Button>
        <details className={styles.filters}>
          <summary>Filtros y capas</summary>
          <form
            className={styles.filterFields}
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              setSelected(undefined);
              setError('');
              setParams(
                (previous) => {
                  const copy = new URLSearchParams(previous);
                  for (const field of ['kind', 'from', 'to', 'geoFolder']) {
                    const value = String(fields.get(field) ?? '');
                    if (value) copy.set(field, value);
                    else copy.delete(field);
                  }
                  return copy;
                },
                { replace: true },
              );
            }}
          >
            <label>
              Tipo
              <select name="kind" defaultValue={kind ?? ''}>
                <option value="">Fotos y vídeos</option>
                <option value="photo">Fotos</option>
                <option value="video">Vídeos</option>
              </select>
            </label>
            <label>
              Captura desde
              <input type="date" name="from" defaultValue={from} />
            </label>
            <label>
              Hasta
              <input type="date" name="to" defaultValue={to} />
            </label>
            <label>
              Carpeta
              <select name="geoFolder" defaultValue={folder ?? ''}>
                <option value="">Todas las autorizadas</option>
                {folders.map(({ id, name }) => (
                  <option value={id} key={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" variant="secondary">
              Aplicar filtros
            </Button>
            <label>
              Mapa
              <select
                id="places-map-theme"
                value={availableLayer ?? ''}
                onChange={(event) => {
                  const choice = event.currentTarget.value;
                  if (choice === '') setLayer(undefined);
                  else if (
                    choice === 'streets' ||
                    choice === 'light' ||
                    choice === 'dark' ||
                    choice === 'system'
                  )
                    setLayer(choice);
                }}
              >
                <option value="">Predeterminado</option>
                <option value="system">Igual que Photos</option>
                {external && <option value="streets">Calles</option>}
                <option value="light">Claro</option>
                <option value="dark">Oscuro</option>
              </select>
            </label>
          </form>
        </details>
      </div>
      {settingsError && (
        <Feedback error>
          {settingsError}{' '}
          <Button
            variant="subtle"
            onClick={() => setConfigurationRevision(configurationRevision + 1)}
          >
            Volver a consultar configuración
          </Button>
        </Feedback>
      )}
      {canManageLibrary() &&
        settings?.photonConfigured &&
        settings.backfill && (
          <Feedback>
            Photos está resolviendo ubicaciones en segundo plano.
          </Feedback>
        )}
      <div className={styles.explorer} data-expanded={expanded}>
        <section className={styles.mapSection} aria-label="Explorar el mapa">
          <Suspense fallback={<Feedback>Cargando mapa…</Feedback>}>
            <MapCanvas
              initial={camera}
              command={command}
              layer={style}
              external={Boolean(external)}
              groups={visible}
              activeArea={selected?.area}
              onView={onView}
              onPick={(group) => {
                if (group.count === 1) {
                  void navigate(`/library/${group.sampleId}`, {
                    state: { galleryEntry: true, placesReturn: returnTo },
                  });
                  return;
                }
                setSelected(group);
                setExpanded(true);
              }}
              pin={state?.mediaLocation}
            />
          </Suspense>
          {!external && (
            <small>Países y ciudades principales · Natural Earth</small>
          )}
        </section>
        <section
          className={styles.galleryPanel}
          aria-label="Recuerdos del mapa"
        >
          <div className={styles.galleryHead}>
            <div>
              <h2>
                {title ? `Recuerdos en ${title}` : 'Recuerdos en el mapa'}
              </h2>
              <p>
                {total === undefined
                  ? 'Consultando la región visible…'
                  : total === 1
                    ? '1 recuerdo en la región visible'
                    : `${fmt.format(total)} recuerdos en la región visible`}
              </p>
            </div>
            <Button
              variant="subtle"
              aria-expanded={expanded}
              aria-controls="map-gallery"
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? 'Contraer' : 'Ver recuerdos'}
            </Button>
          </div>
          {error && (
            <Feedback error>
              {error}{' '}
              <Button
                variant="subtle"
                onClick={() => {
                  setError('');
                  setRetry(retry + 1);
                }}
              >
                Reintentar
              </Button>
            </Feedback>
          )}
          {expanded && (
            <div id="map-gallery">
              {selected && (
                <div className={styles.toolbar}>
                  <strong>
                    {fmt.format(selected.count)} recuerdos seleccionados
                  </strong>
                  {!selected.coincident && (
                    <Button
                      variant="secondary"
                      onClick={() =>
                        setCommand({
                          camera: {
                            longitude: selected.longitude,
                            latitude: selected.latitude,
                            zoom: Math.min(20, camera.zoom + 2),
                          },
                        })
                      }
                    >
                      Ampliar zona
                    </Button>
                  )}
                  <Button
                    variant="subtle"
                    onClick={() => setSelected(undefined)}
                  >
                    Volver a la región
                  </Button>
                </div>
              )}
              <PlacesGallery
                key={JSON.stringify([galleryArea, filters])}
                area={galleryArea}
                filters={filters}
                returnTo={returnTo}
              />
              <details
                onToggle={(event) => setHierarchyOpen(event.currentTarget.open)}
              >
                <summary>Explorar lugares reconocidos</summary>
                <nav aria-label="Región reconocida" className={styles.toolbar}>
                  <Button
                    variant="subtle"
                    onClick={() => {
                      setHierarchy(undefined);
                      setGeographicPath([]);
                    }}
                  >
                    Todos los países
                  </Button>
                  {geographicPath.map((name, index) => (
                    <Button
                      variant="subtle"
                      key={`${index}:${name}`}
                      onClick={() => {
                        setHierarchy(undefined);
                        setGeographicPath(geographicPath.slice(0, index + 1));
                      }}
                    >
                      {name}
                    </Button>
                  ))}
                </nav>
                {hierarchyError && <Feedback error>{hierarchyError}</Feedback>}
                {!hierarchy && !hierarchyError && (
                  <Feedback>Buscando lugares reconocidos…</Feedback>
                )}
                {hierarchy?.length === 0 && (
                  <p>No hay más lugares reconocidos en este nivel.</p>
                )}
                <ul className={styles.namedPlaces}>
                  {hierarchy?.map(({ name, bounds, count, coverId }) => (
                    <li key={name}>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setHierarchy(undefined);
                          setHierarchyError('');
                          setGeographicPath([...geographicPath, name]);
                          context(name);
                          setCommand({ bounds });
                        }}
                      >
                        <MediaImage id={coverId} kind="thumbnail" alt="" lazy />
                        {name} · {fmt.format(count)}
                      </Button>
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}
        </section>
      </div>
      {canManageLibrary() && <GpsAudit returnTo={returnTo} />}
      {configure && settings && (
        <MapSettingsDialog
          settings={settings}
          onClose={() => setConfigure(false)}
          onSaved={() => setConfigurationRevision(configurationRevision + 1)}
        />
      )}
    </div>
  );
}

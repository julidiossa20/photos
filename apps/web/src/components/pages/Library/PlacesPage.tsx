import {
  type MediaBounds,
  type PhotoPlace,
  parseMediaArea,
} from '@photos/shared';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
import { MediaImage } from './MediaImage';
import atlas from './naturalEarth.json';
import styles from './PlacesPage.module.css';

type Viewport = { longitude: number; latitude: number; zoom: number };
type NamedPlace = [
  name: string,
  alias: string,
  region: string,
  longitude: number,
  latitude: number,
  zoom: number,
];
const world: Viewport = { longitude: 0, latitude: 0, zoom: 0 };
const maxZoom = 15;
const number = new Intl.NumberFormat('es');
const moves = [
  { label: 'Mover al norte', symbol: '↑', x: 0, y: 1 },
  { label: 'Mover al oeste', symbol: '←', x: -1, y: 0 },
  { label: 'Mover al este', symbol: '→', x: 1, y: 0 },
  { label: 'Mover al sur', symbol: '↓', x: 0, y: -1 },
];

function mapBounds({ longitude, latitude, zoom }: Viewport): MediaBounds {
  const halfWidth = 180 / 2 ** zoom;
  const halfHeight = halfWidth / 2;
  const west = Math.min(
    180 - 2 * halfWidth,
    Math.max(-180, longitude - halfWidth),
  );
  const south = Math.min(
    90 - 2 * halfHeight,
    Math.max(-90, latitude - halfHeight),
  );
  return [west, south, west + 2 * halfWidth, south + 2 * halfHeight];
}

function viewportAt(area: MediaBounds, zoom: number): Viewport {
  const [west, south, east, north] = area;
  return { longitude: (west + east) / 2, latitude: (south + north) / 2, zoom };
}

function initialViewport(
  area: string | null,
  point: { latitude?: number; longitude?: number } | undefined,
) {
  const bounds = area ? parseMediaArea(area) : undefined;
  if (bounds) {
    const zoom = Math.min(
      maxZoom,
      Math.max(
        0,
        Math.round(
          Math.log2(
            360 / Math.max(bounds[2] - bounds[0], 2 * (bounds[3] - bounds[1])),
          ),
        ),
      ),
    );
    return viewportAt(bounds, zoom);
  }
  if (
    typeof point?.latitude === 'number' &&
    Math.abs(point.latitude) <= 90 &&
    typeof point.longitude === 'number' &&
    Math.abs(point.longitude) <= 180
  ) {
    return { latitude: point.latitude, longitude: point.longitude, zoom: 11 };
  }
  return world;
}

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const places = (atlas.places as NamedPlace[]).map((place) => ({
  place,
  name: normalize(place[0]),
  alias: normalize(place[1]),
  full: normalize([place[0], place[2]].join(' ')),
}));

function findPlaces(query: string) {
  const term = normalize(query);
  if (term.length < 2) return [];
  return places
    .flatMap(({ place, name, alias, full }) => {
      if (name === term || alias === term) return [{ place, rank: 0 }];
      if (name.startsWith(term) || alias.startsWith(term))
        return [{ place, rank: 1 }];
      return name.includes(term) || alias.includes(term) || full.includes(term)
        ? [{ place, rank: 2 }]
        : [];
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 8)
    .map(({ place }) => place);
}

function photoCount(count: number) {
  return count === 1 ? '1 foto' : `${number.format(count)} fotos`;
}

const galleryFor = (area: string) =>
  `/library?${new URLSearchParams({ area, kind: 'photo', search: '1' })}`;

export default function PlacesPage() {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [viewport, setViewport] = useState(() =>
    initialViewport(params.get('area'), location.state?.mediaLocation),
  );
  const [data, setData] = useState<{ area: string; places: PhotoPlace[] }>();
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [showMatches, setShowMatches] = useState(false);
  const [selected, setSelected] = useState<PhotoPlace>();
  const drag = useRef<{ id: number; x: number; y: number }>(undefined);
  const [west, south, east, north] = mapBounds(viewport);
  const area = [west, south, east, north].join(',');
  const width = east - west;
  const height = north - south;
  const visible = data?.area === area ? data.places : undefined;
  const matches = showMatches ? findPlaces(query) : [];

  useEffect(() => {
    const request = new AbortController();
    const area = mapBounds(viewport).join(',');
    void api.listPhotoPlaces(area, request.signal).then(
      (places) => {
        if (!request.signal.aborted) setData({ area, places });
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [viewport]);

  function move(next: Viewport) {
    const bounds = mapBounds(next);
    if (bounds.join(',') === area) return;
    setError('');
    setSelected(undefined);
    setViewport(viewportAt(bounds, next.zoom));
    setParams({ area: bounds.join(',') }, { replace: true });
  }

  function pan(x: number, y: number) {
    move({
      ...viewportAt([west, south, east, north], viewport.zoom),
      longitude: (west + east) / 2 + x * width,
      latitude: (south + north) / 2 + y * height,
    });
  }

  function zoom(change: number) {
    move(viewportAt([west, south, east, north], viewport.zoom + change));
  }

  return (
    <div className={styles.page}>
      <PageHeading
        title="Lugares"
        actions={<HelpLink article="places" topic="Lugares" />}
      />
      <Panel className={styles.panel}>
        <label>
          Buscar ciudad o país
          <input
            type="search"
            maxLength={100}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setShowMatches(true);
            }}
          />
        </label>
        {showMatches &&
          normalize(query).length >= 2 &&
          (matches.length ? (
            <ul className={styles.matches} aria-label="Lugares encontrados">
              {matches.map(([name, , region, longitude, latitude, zoom]) => {
                const label = region ? `${name} · ${region}` : name;
                return (
                  <li key={`${name}-${longitude}-${latitude}`}>
                    <Button
                      type="button"
                      variant="subtle"
                      onClick={() => {
                        move({ latitude, longitude, zoom });
                        setShowMatches(false);
                        setQuery(name);
                      }}
                    >
                      {label}
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Feedback>No encontramos ese lugar.</Feedback>
          ))}
        <div className={styles.controls}>
          <Button
            type="button"
            variant="secondary"
            aria-label="Acercar mapa"
            disabled={viewport.zoom === maxZoom}
            onClick={() => zoom(1)}
          >
            +
          </Button>
          <Button
            type="button"
            variant="secondary"
            aria-label="Alejar mapa"
            disabled={!viewport.zoom}
            onClick={() => zoom(-1)}
          >
            −
          </Button>
          {moves.map(({ label, symbol, x, y }) => (
            <Button
              key={label}
              type="button"
              variant="secondary"
              aria-label={label}
              disabled={!viewport.zoom}
              onClick={() => pan(x / 4, y / 4)}
            >
              {symbol}
            </Button>
          ))}
          <Button
            type="button"
            variant="subtle"
            onClick={() => {
              move(world);
              setShowMatches(false);
              setQuery('');
            }}
          >
            Ver el mundo
          </Button>
        </div>
        <div className={styles.map}>
          <svg
            role="img"
            viewBox={`${west} ${-north} ${width} ${height}`}
            preserveAspectRatio="none"
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0 || !viewport.zoom)
                return;
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = {
                id: event.pointerId,
                x: event.clientX,
                y: event.clientY,
              };
            }}
            onPointerUp={(event) => {
              const start = drag.current;
              if (!start || start.id !== event.pointerId) return;
              drag.current = undefined;
              const rect = event.currentTarget.getBoundingClientRect();
              if (rect.width && rect.height)
                pan(
                  (start.x - event.clientX) / rect.width,
                  (event.clientY - start.y) / rect.height,
                );
            }}
            onPointerCancel={() => {
              drag.current = undefined;
            }}
          >
            <title>Mapa de fotografías</title>
            <path
              d={atlas.land}
              className={styles.land}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {visible?.map((place, index) => (
            <button
              type="button"
              key={place.area}
              className={styles.marker}
              aria-label={`Zona ${index + 1}, ${photoCount(place.count)}`}
              aria-pressed={selected?.area === place.area}
              style={{
                left: `${(100 * (place.longitude - west)) / width}%`,
                top: `${(100 * (north - place.latitude)) / height}%`,
              }}
              onClick={() => setSelected(place)}
            >
              {number.format(place.count)}
            </button>
          ))}
        </div>
        <small>Cartografía y nombres de lugares de Natural Earth.</small>
        {error ? (
          <Feedback error>
            {error}{' '}
            <Button
              type="button"
              variant="subtle"
              onClick={() => {
                setError('');
                setViewport({ ...viewport });
              }}
            >
              Reintentar
            </Button>
          </Feedback>
        ) : !visible ? (
          <Feedback>Buscando fotos en el mapa…</Feedback>
        ) : !visible.length ? (
          <Feedback>No hay fotos con coordenadas en esta zona.</Feedback>
        ) : (
          <ButtonLink
            variant="subtle"
            to={galleryFor(area)}
            state={{ placesArea: area }}
          >
            Ver fotos del mapa
          </ButtonLink>
        )}
      </Panel>
      {selected && (
        <Panel className={styles.selected} aria-label="Zona seleccionada">
          {selected.coverId && (
            <MediaImage id={selected.coverId} kind="thumbnail" alt="" />
          )}
          <div>
            <h2>{photoCount(selected.count)} en esta zona</h2>
            <div className={styles.controls}>
              {selected.count === 1 ? (
                <ButtonLink
                  to={`/library/${selected.sampleId}`}
                  state={{ galleryEntry: true }}
                >
                  Abrir foto
                </ButtonLink>
              ) : (
                <ButtonLink
                  to={galleryFor(selected.area)}
                  state={{ placesArea: area }}
                >
                  Ver fotos de esta zona
                </ButtonLink>
              )}
              {viewport.zoom < maxZoom && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    move({
                      latitude: selected.latitude,
                      longitude: selected.longitude,
                      zoom: Math.min(maxZoom, viewport.zoom + 2),
                    })
                  }
                >
                  Ampliar zona
                </Button>
              )}
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}

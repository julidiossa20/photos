import { naturalEarthPlaces } from '@photos/shared/natural-earth';
import type { FeatureCollection, Point, Polygon } from 'geojson';
import type {
  StyleSpecification,
  VectorSourceSpecification,
} from 'maplibre-gl';
import { api } from '../../../services/api';
import atlas from './naturalEarth.json';

const land: FeatureCollection<Polygon> = {
  type: 'FeatureCollection',
  features: atlas.land.split('Z').flatMap((ring) => {
    const points = [...ring.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(
      ([, x, y]) => [Number(x), -Number(y)],
    );
    const first = points[0];
    if (!first || points.length < 3) return [];
    return [
      {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: [[...points, first]] },
      },
    ];
  }),
};
const labels: FeatureCollection<Point> = {
  type: 'FeatureCollection',
  features: naturalEarthPlaces.map(
    ([name, , region, longitude, latitude], order) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
      properties: { name, city: Boolean(region), order },
    }),
  ),
};

export type MapLayer = 'streets' | 'light' | 'dark';

export function localMap(layer: MapLayer): StyleSpecification {
  const dark = layer === 'dark';
  return {
    version: 8,
    sources: {
      earth: { type: 'geojson', data: land, attribution: 'Natural Earth' },
      names: { type: 'geojson', data: labels },
    },
    layers: [
      {
        id: 'water',
        type: 'background',
        paint: { 'background-color': dark ? '#203539' : '#cce1e9' },
      },
      {
        id: 'land',
        type: 'fill',
        source: 'earth',
        paint: {
          'fill-color': dark ? '#3d524a' : '#e8ede0',
          'fill-outline-color': dark ? '#687f72' : '#9eb6a5',
        },
      },
      ...[true, false].map((city) => ({
        id: city ? 'city-names' : 'country-names',
        type: 'symbol' as const,
        source: 'names',
        minzoom: city ? 5 : 0,
        maxzoom: city ? 24 : 7,
        filter: ['==', ['get', 'city'], city] as [
          '==',
          ['get', string],
          boolean,
        ],
        layout: {
          'text-field': ['get', 'name'] as ['get', string],
          'text-font': ['sans-serif'],
          'text-size': city ? 13 : 15,
          'symbol-sort-key': ['get', 'order'] as ['get', string],
        },
        paint: {
          'text-color': dark ? '#e5f1e9' : '#263e34',
          'text-halo-color': dark ? '#243b36' : '#f5f8ee',
          'text-halo-width': 1.5,
        },
      })),
    ],
  };
}

const provider = 'https://tiles.openfreemap.org';
const styles = { streets: 'liberty', light: 'positron', dark: 'dark' } as const;
type TileMetadata = Pick<
  VectorSourceSpecification,
  'tiles' | 'attribution' | 'minzoom' | 'maxzoom' | 'bounds'
>;
async function mapJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(api.mapAsset(path), {
    signal,
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`Mapa: ${response.status}`);
  return response.json();
}

export async function vectorMap(layer: MapLayer, signal: AbortSignal) {
  const [style, planet] = await Promise.all([
    mapJson<StyleSpecification>(`/styles/${styles[layer]}`, signal),
    mapJson<TileMetadata>('/planet', signal),
  ]);
  const source = style.sources?.openmaptiles;
  if (
    source?.type !== 'vector' ||
    source.url !== `${provider}/planet` ||
    !planet.tiles?.length ||
    !style.layers?.length
  )
    throw new Error('Estilo cartográfico incompatible');
  const { url: _url, ...vector } = source;
  style.sources.openmaptiles = {
    ...vector,
    tiles: planet.tiles,
    attribution: planet.attribution,
    minzoom: planet.minzoom,
    maxzoom: planet.maxzoom,
    bounds: planet.bounds,
  };
  if (layer === 'dark') {
    for (const styleLayer of style.layers) {
      if (styleLayer.type === 'symbol' && styleLayer.layout?.['text-field'])
        styleLayer.paint = {
          ...styleLayer.paint,
          'text-color': '#c5d4ce',
          'text-halo-color': '#181e1c',
          'text-halo-width': 1.2,
        };
    }
  }
  return style;
}

export function mapResource(input: string) {
  const url = new URL(input, location.origin);
  if (url.origin === provider)
    return { url: api.mapAsset(decodeURIComponent(url.pathname)) };
  if (url.origin === location.origin) return { url: url.href };
  return { url: api.mapAsset('/unavailable') };
}

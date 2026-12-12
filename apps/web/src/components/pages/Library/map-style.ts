import { naturalEarthPlaces } from '@photos/shared/natural-earth';
import type { FeatureCollection, Point, Polygon } from 'geojson';
import type {
  StyleSpecification,
  SymbolLayerSpecification,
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
    name: `Natural Earth · ${dark ? 'dark' : 'light'}`,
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
const spanishName: NonNullable<
  SymbolLayerSpecification['layout']
>['text-field'] = [
  'coalesce',
  ['get', 'name:es'],
  ['get', 'name'],
  ['get', 'name:latin'],
  '',
];
const ruralPlaces = ['hamlet', 'isolated_dwelling'];
const neighborhoods = ['suburb', 'quarter', 'neighbourhood'];
const nameLayers = [
  'place',
  'transportation_name',
  'poi',
  'park',
  'water_name',
  'aerodrome_label',
];

const darkFills: Record<string, string> = {
  water: '#263f57',
  landuse_residential: '#383e48',
  landcover_wood: '#344b41',
  landuse_park: '#3e5a48',
  building: '#505564',
};
const darkLines: Record<string, string> = {
  waterway: '#547995',
  highway_path: '#88978c',
  highway_minor: '#767c89',
  highway_major_casing: '#45424b',
  highway_major_inner: '#b5a080',
  highway_major_subtle: '#a38e74',
  highway_motorway_casing: '#544643',
  highway_motorway_inner: '#d3ac75',
  highway_motorway_subtle: '#c69e68',
  boundary_state: '#9399ba',
  'boundary_country_z0-4': '#c4bfd4',
  'boundary_country_z5-': '#b3aec9',
};

function cartographicDetail(style: StyleSpecification, dark: boolean) {
  const labelPaint = {
    'text-color': dark ? '#ecedf1' : '#354453',
    'text-halo-color': dark ? '#282f39' : '#f6f7f5',
    'text-halo-width': 1.4,
  };
  const localized = style.layers.filter(
    ({ id }) => id !== 'place_other' && id !== 'place_suburb',
  );
  for (const layer of localized) {
    if (layer.type === 'symbol' && layer.layout?.['text-field']) {
      if (
        layer['source-layer'] &&
        nameLayers.includes(layer['source-layer']) &&
        !/shield|ref/.test(layer.id)
      )
        layer.layout = { ...layer.layout, 'text-field': spanishName };
      if (dark) layer.paint = { ...layer.paint, ...labelPaint };
      if (layer.id === 'label_other') {
        layer.filter = [
          'match',
          ['get', 'class'],
          [
            'city',
            'continent',
            'country',
            'state',
            'town',
            'village',
            ...ruralPlaces,
            ...neighborhoods,
          ],
          false,
          true,
        ];
      }
    }
    if (dark && layer.type === 'background')
      layer.paint = { ...layer.paint, 'background-color': '#2d333d' };
    if (dark && layer.type === 'fill' && darkFills[layer.id]) {
      const { 'fill-pattern': _pattern, ...paint } = layer.paint ?? {};
      layer.paint = {
        ...paint,
        'fill-color': darkFills[layer.id],
        'fill-opacity': 1,
      };
      if (layer.id === 'building')
        layer.paint['fill-outline-color'] = '#5e6574';
    }
    if (dark && layer.type === 'line' && darkLines[layer.id])
      layer.paint = { ...layer.paint, 'line-color': darkLines[layer.id] };
  }
  const detail: StyleSpecification['layers'] = [
    {
      id: 'photos-local-boundaries',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'boundary',
      minzoom: 10,
      filter: [
        'all',
        ['>=', ['get', 'admin_level'], 5],
        ['<=', ['get', 'admin_level'], 10],
      ],
      paint: {
        'line-color': dark ? '#8c91ab' : '#788393',
        'line-width': 1,
        'line-opacity': 0.6,
        'line-dasharray': [3, 3],
      },
    },
    ...[
      {
        id: 'photos-rural',
        sourceLayer: 'place',
        classes: ruralPlaces,
        zoom: 11,
      },
      {
        id: 'photos-neighborhoods',
        sourceLayer: 'place',
        classes: neighborhoods,
        zoom: 12,
      },
      {
        id: 'photos-parks',
        sourceLayer: 'park',
        classes: [
          'national_park',
          'nature_reserve',
          'protected_area',
          'sustainable',
        ],
        zoom: 11,
      },
      ...(!localized.some(
        (layer) => 'source-layer' in layer && layer['source-layer'] === 'poi',
      )
        ? [
            {
              id: 'photos-landmarks',
              sourceLayer: 'poi',
              classes: [
                'park',
                'garden',
                'attraction',
                'museum',
                'monument',
                'town_hall',
              ],
              zoom: 15,
            },
          ]
        : []),
    ].map(
      ({ id, sourceLayer, classes, zoom }): SymbolLayerSpecification => ({
        id,
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': sourceLayer,
        minzoom: zoom,
        filter: ['match', ['get', 'class'], classes, true, false],
        layout: {
          'text-field': spanishName,
          'text-font': ['Noto Sans Regular'],
          'text-size': 12,
          'text-padding': 4,
          'text-max-width': 14,
        },
        paint: labelPaint,
      }),
    ),
  ];
  const firstPlace = localized.findIndex(
    (layer) => layer.type === 'symbol' && layer['source-layer'] === 'place',
  );
  if (firstPlace < 0) return [...localized, ...detail];
  return [
    ...localized.slice(0, firstPlace),
    ...detail,
    ...localized.slice(firstPlace),
  ];
}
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
  style.layers = cartographicDetail(style, layer === 'dark');
  return style;
}

export function mapResource(input: string) {
  const url = new URL(input, location.origin);
  if (url.origin === provider)
    return { url: api.mapAsset(decodeURIComponent(url.pathname)) };
  if (url.origin === location.origin) return { url: url.href };
  return { url: api.mapAsset('/unavailable') };
}

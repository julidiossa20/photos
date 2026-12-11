import type { FeatureCollection, Polygon } from 'geojson';
import type { StyleSpecification } from 'maplibre-gl';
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

export type MapLayer = 'streets' | 'light' | 'dark';

export function localMap(layer: MapLayer): StyleSpecification {
  const dark = layer === 'dark';
  return {
    version: 8,
    sources: {
      earth: { type: 'geojson', data: land, attribution: 'Natural Earth' },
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
    ],
  };
}

const provider = 'https://tiles.openfreemap.org';
const styles = { streets: 'liberty', light: 'positron', dark: 'dark' } as const;
export const vectorMap = (layer: MapLayer) =>
  `${provider}/styles/${styles[layer]}`;

export function mapResource(input: string) {
  const url = new URL(input, location.origin);
  if (url.origin === provider)
    return { url: api.mapAsset(decodeURIComponent(url.pathname)) };
  if (url.origin === location.origin) return { url: url.href };
  return { url: api.mapAsset('/unavailable') };
}

import type { PlaceLabel } from '@photos/shared';
import { naturalEarthPlaces } from '@photos/shared/natural-earth';
import countryData from './natural-earth-countries.json' with { type: 'json' };

type Point = [longitude: number, latitude: number];
type Country = [
  name: string,
  code: string | null,
  Point[][][],
  aliases: string[],
];
const normalize = (name: string) =>
  name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
const countries = (countryData as Country[]).map(
  ([name, code, polygons, aliases]) => {
    const names = [name, ...aliases].map(normalize);
    return {
      name,
      code,
      polygons: polygons.flatMap(([outer, ...holes]) => {
        if (!outer?.length) return [];
        const xs = outer.map(([x]) => x);
        const ys = outer.map(([, y]) => y);
        return [
          {
            outer,
            holes,
            west: Math.min(...xs),
            east: Math.max(...xs),
            south: Math.min(...ys),
            north: Math.max(...ys),
          },
        ];
      }),
      towns: naturalEarthPlaces.filter(
        ([, , region]) =>
          region && names.includes(normalize(region.split(',').at(-1) ?? '')),
      ),
    };
  },
);

function inside(ring: Point[], x: number, y: number) {
  let contained = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (
      a &&
      b &&
      a[1] > y !== b[1] > y &&
      x < a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])
    )
      contained = !contained;
  }
  return contained;
}

export function recognizeLocalPlace(
  latitude: number,
  longitude: number,
): PlaceLabel | null {
  const country = countries.find(({ polygons }) =>
    polygons.some(
      ({ west, east, south, north, outer, holes }) =>
        longitude >= west &&
        longitude <= east &&
        latitude >= south &&
        latitude <= north &&
        inside(outer, longitude, latitude) &&
        !holes.some((ring) => inside(ring, longitude, latitude)),
    ),
  );
  if (!country) return null;
  const rad = Math.PI / 180;
  let nearest: string | null = null;
  let minimum = Math.sin(25 / (2 * 6371)) ** 2;
  for (const [name, , , x, y] of country.towns) {
    const distance =
      Math.sin(((y - latitude) * rad) / 2) ** 2 +
      Math.cos(latitude * rad) *
        Math.cos(y * rad) *
        Math.sin(((x - longitude) * rad) / 2) ** 2;
    if (distance < minimum) {
      minimum = distance;
      nearest = name;
    }
  }
  return {
    name: nearest ? `Cerca de ${nearest}` : country.name,
    country: country.name,
    countryCode: country.code,
    region: null,
    province: null,
    municipality: null,
    locality: null,
    street: null,
    houseNumber: null,
    precision: nearest ? 'nearby-city' : 'country',
    source: 'natural-earth',
    resolvedAt: new Date().toISOString(),
  };
}

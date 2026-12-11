import type { MediaBounds } from '@photos/shared';

export const longitude = "(item.metadata->'location'->>'longitude')::float8";
export const latitude = "(item.metadata->'location'->>'latitude')::float8";
export const locationPoint = (alias: string) =>
  `round((${alias}.metadata->'location'->>'latitude')::numeric,5)::text || ',' ||
   round((${alias}.metadata->'location'->>'longitude')::numeric,5)::text`;

export function inMediaArea(
  [west, south, east, north]: MediaBounds,
  bind: (value: string) => string,
) {
  return `${longitude} >= ${bind(String(west))}::float8
    AND ${longitude} ${east === 180 ? '<=' : '<'} ${bind(String(east))}::float8
    AND ${latitude} >= ${bind(String(south))}::float8
    AND ${latitude} ${north === 90 ? '<=' : '<'} ${bind(String(north))}::float8`;
}

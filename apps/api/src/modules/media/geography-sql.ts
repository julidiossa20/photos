import type { MediaBounds } from '@photos/shared';

export const longitude = "(item.metadata->'location'->>'longitude')::float8";
export const latitude = "(item.metadata->'location'->>'latitude')::float8";
export const validLocation = (alias: string) => `CASE WHEN
   jsonb_typeof(${alias}.metadata->'location'->'latitude')='number' AND
   jsonb_typeof(${alias}.metadata->'location'->'longitude')='number'
   THEN abs((${alias}.metadata->'location'->>'latitude')::numeric)<=90
     AND abs((${alias}.metadata->'location'->>'longitude')::numeric)<=180 ELSE false END`;
export const locationPoint = (alias: string) =>
  `CASE WHEN (${validLocation(alias)}) THEN 'v2:' ||
   trim_scale((${alias}.metadata->'location'->>'latitude')::numeric)::text || ',' ||
   trim_scale((${alias}.metadata->'location'->>'longitude')::numeric)::text END`;

export function inMediaArea(
  [west, south, east, north]: MediaBounds,
  bind: (value: string) => string,
) {
  const left = `${longitude} >= ${bind(String(west))}::float8`;
  const right = `${longitude} ${east === 180 ? '<=' : '<'} ${bind(String(east))}::float8`;
  return `(${left} ${west > east ? 'OR' : 'AND'} ${right})
    AND ${latitude} >= ${bind(String(south))}::float8
    AND ${latitude} ${north === 90 ? '<=' : '<'} ${bind(String(north))}::float8`;
}

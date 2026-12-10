import {
  type MediaBounds,
  type PhotoPlace,
  parseMediaArea,
} from '@photos/shared';
import type { DataSource } from 'typeorm';
import { libraryVisibility } from './timeline.js';

const longitude = "(item.metadata->'location'->>'longitude')::float8";
const latitude = "(item.metadata->'location'->>'latitude')::float8";

export function inMediaArea(
  [west, south, east, north]: MediaBounds,
  bind: (value: string) => string,
) {
  return `${longitude} >= ${bind(String(west))}::float8
    AND ${longitude} ${east === 180 ? '<=' : '<'} ${bind(String(east))}::float8
    AND ${latitude} >= ${bind(String(south))}::float8
    AND ${latitude} ${north === 90 ? '<=' : '<'} ${bind(String(north))}::float8`;
}

export async function listPhotoPlaces(
  db: DataSource,
  owner: string,
  area: string,
): Promise<PhotoPlace[]> {
  const bounds = parseMediaArea(area);
  if (!bounds) return [];
  const [west, south, east, north] = bounds;
  // Align cells to the world grid and choose the size from the visible area.
  const target = Math.max((east - west) / 12, (north - south) / 6, 0.001);
  const step = 30 / 2 ** Math.max(0, Math.floor(Math.log2(30 / target)));
  const parameters = [owner, String(step)];
  const within = inMediaArea(bounds, (value) => `$${parameters.push(value)}`);
  const rows: (Omit<PhotoPlace, 'area'> & { x: number; y: number })[] =
    await db.query(
      `WITH located AS (
        SELECT item.id, ${longitude} AS longitude, ${latitude} AS latitude,
          processing.status = 'ready' AS ready
        FROM media item
        JOIN processing_jobs processing
          ON processing.owner_id = item.owner_id AND processing.media_id = item.id
        WHERE item.owner_id = $1 AND ${libraryVisibility}
          AND item.metadata->>'kind' = 'photo' AND ${within}
      ), cells AS (
        SELECT *,
          LEAST(floor(longitude / $2::float8), 180 / $2::float8 - 1)::int AS x,
          LEAST(floor(latitude / $2::float8), 90 / $2::float8 - 1)::int AS y
        FROM located
      )
      SELECT x, y, avg(latitude) AS latitude, avg(longitude) AS longitude,
        count(*)::integer AS count, min(id::text) AS "sampleId",
        min(id::text) FILTER (WHERE ready) AS "coverId"
      FROM cells GROUP BY x, y ORDER BY count DESC, x, y`,
      parameters,
    );
  return rows.map(({ x, y, ...group }) => ({
    ...group,
    area: [
      Math.max(west, x * step),
      Math.max(south, y * step),
      Math.min(east, (x + 1) * step),
      Math.min(north, (y + 1) * step),
    ].join(','),
  }));
}

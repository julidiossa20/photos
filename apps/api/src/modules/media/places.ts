import {
  type MediaBounds,
  type MediaSearch,
  type PhotoPlace,
  parseMediaArea,
} from '@photos/shared';
import type { DataSource } from 'typeorm';
import { latitude, locationPoint, longitude } from './geography-sql.js';
import { mediaSearchConditions } from './search.js';
import { libraryVisibility } from './timeline.js';

function geographicRows(owner: string, search: MediaSearch) {
  const parameters = [owner];
  const conditions = mediaSearchConditions(
    search,
    (value) => `$${parameters.push(value)}`,
  );
  const where = `item.owner_id = $1 AND ${libraryVisibility}
    AND item.metadata->'location'->>'longitude' IS NOT NULL
    ${conditions.map((condition) => `AND ${condition}`).join(' ')}`;
  return { parameters, where };
}

export async function listPhotoPlaces(
  db: DataSource,
  owner: string,
  area: string,
  search: MediaSearch = {},
): Promise<PhotoPlace[]> {
  const bounds = parseMediaArea(area);
  if (!bounds) return [];
  const [west, south, east, north] = bounds;
  const target = Math.max((east - west) / 12, (north - south) / 6, 0.00006);
  const step = 30 / 2 ** Math.max(0, Math.floor(Math.log2(30 / target)));
  const { parameters, where } = geographicRows(owner, { ...search, area });
  const cell = `$${parameters.push(String(step))}::float8`;
  const rows: (Omit<PhotoPlace, 'area'> & { x: number; y: number })[] =
    await db.query(
      `WITH located AS (
        SELECT item.id, ${longitude} AS longitude, ${latitude} AS latitude,
          processing.status = 'ready' AS ready
        FROM media item LEFT JOIN processing_jobs processing
          ON processing.owner_id = item.owner_id AND processing.media_id = item.id
        WHERE ${where}
      ), cells AS (
        SELECT *,
          LEAST(floor(longitude / ${cell}), 180 / ${cell} - 1)::int AS x,
          LEAST(floor(latitude / ${cell}), 90 / ${cell} - 1)::int AS y
        FROM located
      )
      SELECT x, y, avg(latitude) AS latitude, avg(longitude) AS longitude,
        count(*)::integer AS count, min(id::text) AS "sampleId",
        min(id::text) FILTER (WHERE ready) AS "coverId"
      FROM cells GROUP BY x, y ORDER BY count DESC, x, y LIMIT 180`,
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

export async function geographicBounds(
  db: DataSource,
  owner: string,
  search: MediaSearch,
): Promise<MediaBounds | null> {
  const { where, parameters } = geographicRows(owner, search);
  const [bounds] = await db.query(
    `SELECT min(${longitude}) AS west,min(${latitude}) AS south,max(${longitude}) AS east,max(${latitude}) AS north
      FROM media item WHERE ${where}`,
    parameters,
  );
  if (bounds?.west == null) return null;
  return [bounds.west, bounds.south, bounds.east, bounds.north];
}

const levels = [
  'country',
  'region',
  'province',
  'municipality',
  'locality',
] as const;
export async function geographicHierarchy(
  db: DataSource,
  owner: string,
  search: MediaSearch,
  path: string[],
) {
  const { where, parameters } = geographicRows(owner, search);
  const bind = (value: string) => `$${parameters.push(value)}`;
  // Skip unavailable administrative levels while preserving the identities of ancestors.
  const ordered = [
    ...levels.map((level) => `NULLIF(geo.label->>'${level}','')`),
    "CASE WHEN geo.label->>'source' = 'natural-earth' AND geo.label->>'precision' = 'nearby-city' THEN geo.label->>'name' END",
  ].join(', ');
  const hierarchy = `ARRAY(SELECT value FROM unnest(ARRAY[${ordered}]) WITH ORDINALITY AS entry(value, position)
    WHERE value IS NOT NULL ORDER BY position)`;
  const length = path.length;
  const ancestors = path
    .map((value, i) => ` AND path[${i + 1}] = ${bind(value)}`)
    .join('');
  return db.query(
    `
    WITH places AS (
      SELECT item.id, ${longitude} AS longitude, ${latitude} AS latitude, ${hierarchy} AS path
      FROM media item JOIN media_geocodes geo ON geo.owner_id = item.owner_id AND geo.media_id = item.id
        AND geo.point = (${locationPoint('item')}) AND geo.label IS NOT NULL
      WHERE ${where}
    )
    SELECT path[${length + 1}] AS name, min(id::text) AS "coverId", count(*)::integer AS count,
      ARRAY[min(longitude),min(latitude),max(longitude),max(latitude)] AS bounds
    FROM places WHERE cardinality(path) > ${length} ${ancestors}
    GROUP BY path[${length + 1}] ORDER BY count DESC,name LIMIT 40`,
    parameters,
  );
}

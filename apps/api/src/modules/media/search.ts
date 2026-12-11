import { type MediaSearch, parseMediaArea } from '@photos/shared';
import { inMediaArea, locationPoint } from './geography-sql.js';
import { reviewNeedsSql } from './review.js';
import { captureMonthSql, captureTimeSql } from './timeline.js';

const vector = `to_tsvector('simple',
  coalesce(item.metadata->>'originalName', '') || ' ' ||
  coalesce(item.metadata->>'title', '') || ' ' ||
  coalesce(item.metadata->'description'->>'text', '')
)`;

export function mediaSearchConditions(
  filters: MediaSearch,
  bind: (value: string) => string,
) {
  const conditions: string[] = [];
  if (filters.review)
    conditions.push(`item.review_state = ${bind(filters.review)}`);
  if (filters.need) conditions.push(reviewNeedsSql[filters.need]);
  if (filters.q) {
    const term = bind(filters.q);
    conditions.push(
      `(${vector} @@ plainto_tsquery('simple', ${term})
        OR strpos(lower(item.metadata->>'originalName'), lower(${term})) > 0
        OR strpos(lower(item.metadata->>'title'), lower(${term})) > 0
        OR EXISTS (
          SELECT 1 FROM media_geocodes geo WHERE geo.owner_id = item.owner_id AND geo.media_id = item.id
            AND geo.point = (${locationPoint('item')}) AND geo.status = 'resolved'
            AND strpos(lower(concat_ws(' ',geo.label->>'name',geo.label->>'country',geo.label->>'region',
              geo.label->>'province',geo.label->>'municipality',geo.label->>'locality',geo.label->>'street')), lower(${term})) > 0))`,
    );
  }
  if (filters.kind)
    conditions.push(`item.metadata->>'kind' = ${bind(filters.kind)}`);
  const capture = `left(${captureTimeSql}, 10)`;
  if (filters.from || filters.to) conditions.push(`${capture} <> ''`);
  if (filters.from) {
    // Keep a year-only capture eligible when the lower limit includes January 1.
    const startPeriod = filters.from.slice(
      0,
      filters.from.endsWith('-01-01') ? 4 : 7,
    );
    conditions.push(
      `${captureMonthSql} >= ${bind(startPeriod)}`,
      `CASE length(${capture}) WHEN 4 THEN ${capture} || '-01-01'
       WHEN 7 THEN ${capture} || '-01' ELSE ${capture} END >= ${bind(filters.from)}`,
    );
  }
  if (filters.to) {
    conditions.push(
      `${captureMonthSql} <= ${bind(filters.to.slice(0, 7))}`,
      `CASE length(${capture}) WHEN 4 THEN (${capture} || '-12-31')::date
       WHEN 7 THEN ((${capture} || '-01')::date + interval '1 month - 1 day')::date
       ELSE NULLIF(${capture}, '')::date END <= ${bind(filters.to)}::date`,
    );
  }
  if (filters.camera)
    conditions.push(`strpos(lower(concat_ws(' ', item.metadata->'camera'->>'make',
    item.metadata->'camera'->>'model')), lower(${bind(filters.camera)})) > 0`);
  if (filters.device)
    conditions.push(`item.metadata->>'deviceType' = ${bind(filters.device)}`);
  if (filters.location === 'yes')
    conditions.push("item.metadata->'location'->>'latitude' IS NOT NULL");
  if (filters.location === 'no')
    conditions.push("item.metadata->'location'->>'latitude' IS NULL");
  const bounds = filters.area ? parseMediaArea(filters.area) : undefined;
  if (bounds) conditions.push(inMediaArea(bounds, bind));
  if (filters.geoFolder) {
    conditions.push(`EXISTS (
      WITH RECURSIVE tree(id) AS (
        SELECT id FROM album_folders WHERE owner_id = item.owner_id AND id = ${bind(filters.geoFolder)}::uuid
        UNION ALL SELECT folder.id FROM album_folders folder JOIN tree ON folder.parent_id = tree.id
          WHERE folder.owner_id = item.owner_id
      )
      SELECT 1 FROM family_folder_media direct JOIN tree ON tree.id = direct.folder_id
        WHERE direct.owner_id = item.owner_id AND direct.media_id = item.id
      UNION ALL
      SELECT 1 FROM album_media link JOIN albums album ON (album.owner_id,album.id) = (link.owner_id,link.album_id)
        JOIN tree ON tree.id = album.folder_id WHERE link.owner_id = item.owner_id AND link.media_id = item.id
          AND album.rules IS NULL
    )`);
  }
  if (filters.tag)
    conditions.push(`EXISTS (SELECT 1 FROM media_tag_memberships membership
      WHERE membership.owner_id = item.owner_id AND membership.media_id = item.id
        AND membership.tag_id = ${bind(filters.tag)})`);
  if (filters.inAlbum)
    conditions.push(`EXISTS (SELECT 1 FROM album_media member
      WHERE member.owner_id = item.owner_id AND member.media_id = item.id
        AND member.album_id = ${bind(filters.inAlbum)})`);
  if (filters.origin)
    conditions.push(`EXISTS (SELECT 1 FROM media_sources source
      WHERE source.owner_id = item.owner_id AND source.media_id = item.id
        AND split_part(source.source_key, ':', 1) = ${bind(filters.origin)})`);
  if (filters.format)
    conditions.push(`item.metadata->>'mime' = ${bind(filters.format)}`);
  if (filters.minWidth !== undefined)
    conditions.push(
      `(item.metadata->>'width')::integer >= ${bind(String(filters.minWidth))}::integer`,
    );
  if (filters.minHeight !== undefined)
    conditions.push(
      `(item.metadata->>'height')::integer >= ${bind(String(filters.minHeight))}::integer`,
    );
  if (filters.minDuration !== undefined)
    conditions.push(
      `(item.metadata->'video'->>'durationSeconds')::numeric >= ${bind(String(filters.minDuration))}::numeric`,
    );
  if (filters.maxDuration !== undefined)
    conditions.push(
      `(item.metadata->'video'->>'durationSeconds')::numeric <= ${bind(String(filters.maxDuration))}::numeric`,
    );
  return conditions;
}

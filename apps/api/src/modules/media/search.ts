import type { MediaSearch } from '@photos/shared';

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
  if (filters.q)
    conditions.push(
      `${vector} @@ plainto_tsquery('simple', ${bind(filters.q)})`,
    );
  if (filters.kind)
    conditions.push(`item.metadata->>'kind' = ${bind(filters.kind)}`);
  if (filters.from || filters.to)
    conditions.push("item.metadata->'capturedAt'->>'instant' IS NOT NULL");
  if (filters.from)
    conditions.push(
      `item.sort_at >= ${bind(filters.from)}::date::timestamp AT TIME ZONE 'UTC'`,
    );
  if (filters.to)
    conditions.push(
      `item.sort_at < ((${bind(filters.to)}::date + 1)::timestamp AT TIME ZONE 'UTC')`,
    );
  if (filters.camera)
    conditions.push(`strpos(lower(concat_ws(' ', item.metadata->'camera'->>'make',
    item.metadata->'camera'->>'model')), lower(${bind(filters.camera)})) > 0`);
  if (filters.device)
    conditions.push(`item.metadata->>'deviceType' = ${bind(filters.device)}`);
  if (filters.location === 'yes')
    conditions.push("item.metadata->'location'->>'latitude' IS NOT NULL");
  if (filters.location === 'no')
    conditions.push("item.metadata->'location'->>'latitude' IS NULL");
  return conditions;
}

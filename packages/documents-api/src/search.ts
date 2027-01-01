import type { DocumentItem, DocumentPeriods } from '@photos/shared';
import type { Router } from 'express';
import type { z } from 'zod';

import { catalog, fields, organizable, queues } from './catalog.js';
import { filters } from './schemas.js';
import type { DocumentServices } from './service.js';

export type Filters = z.infer<typeof filters>;
type Cursor = { d: string | null; c: string; id: string };
const pageSize = 30;
const chronologicalPageSize = 60;
const stamp = `to_char(item.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

function encodeCursor(cursor: Cursor) {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}
function decodeCursor(value: string): Cursor | undefined {
  try {
    const cursor = JSON.parse(Buffer.from(value, 'base64url').toString());
    if (
      (cursor.d === null || /^\d{4}-\d{2}-\d{2}$/.test(cursor.d)) &&
      /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(cursor.c) &&
      /^[0-9a-f-]{36}$/i.test(cursor.id)
    )
      return { d: cursor.d, c: cursor.c, id: cursor.id };
  } catch {
    return undefined;
  }
  return undefined;
}

/** Views where annexes appear as independent, actionable items. */
const reviewViews = new Set(['trash', 'review', 'contributions', 'removals']);

/**
 * Builds the authorized catalog conditions shared by listings and period counters,
 * so the timeline always matches the documents the member can open.
 */
function scopeOf(input: Filters, bind: (value: unknown) => string) {
  // Bind the time zone only when the SQL uses it: PostgreSQL rejects unused parameters.
  let zone: string | undefined;
  const day = () => {
    if (input.criterion === 'document') return 'item.document_date';
    if (input.criterion === 'expiry') return 'item.expires_on';
    zone ??= bind(input.timeZone);
    return `(item.created_at AT TIME ZONE ${zone})::date`;
  };
  const conditions = [
    input.view === 'trash'
      ? 'item.trashed_at IS NOT NULL'
      : 'item.trashed_at IS NULL',
    input.view === 'review'
      ? "item.state='pending'"
      : input.view === 'contributions'
        ? "item.submitted_by=family_scope.actor() AND item.state IN ('pending','rejected')"
        : "item.state='published'",
  ];
  if (input.view !== 'trash')
    conditions.push(
      input.view === 'archive'
        ? 'item.archived_at IS NOT NULL'
        : 'item.archived_at IS NULL',
    );
  if (!reviewViews.has(input.view))
    conditions.push(
      input.q && input.view !== 'organize'
        ? `(item.annex_of IS NULL OR EXISTS (SELECT 1 FROM family_scope.documents parent
            WHERE parent.id=item.annex_of AND parent.state='published' AND parent.trashed_at IS NULL))`
        : 'item.annex_of IS NULL',
    );
  if (input.view === 'expiring') conditions.push('item.expires_on IS NOT NULL');
  if (input.view === 'organize')
    conditions.push(organizable, queues[input.queue]);
  if (input.batch) conditions.push(`item.import_batch_id=${bind(input.batch)}`);
  if (input.view === 'favorites' || input.favorite)
    conditions.push(
      'EXISTS (SELECT 1 FROM public.document_favorites WHERE document_id=item.id AND user_id=family_scope.actor())',
    );
  if (input.view === 'removals')
    conditions.push(
      "EXISTS (SELECT 1 FROM public.document_removals WHERE document_id=item.id AND state='pending')",
    );
  if (input.folder)
    conditions.push(
      input.subfolders
        ? `item.folder_id IN (WITH RECURSIVE tree(id) AS (
            SELECT id FROM family_scope.document_folders WHERE id=${bind(input.folder)}
            UNION ALL SELECT child.id FROM family_scope.document_folders child JOIN tree ON child.parent_id=tree.id
          ) SELECT id FROM tree)`
        : `item.folder_id=${bind(input.folder)}`,
    );
  if (input.format) conditions.push(`item.mime=${bind(input.format)}`);
  if (input.tag) conditions.push(`${bind(input.tag)}=ANY(item.tags)`);
  if (input.organization)
    conditions.push(`item.organization=${bind(input.organization)}`);
  if (input.expiry === 'expired')
    conditions.push('item.expires_on < current_date');
  if (input.expiry === 'soon')
    conditions.push(
      "item.expires_on BETWEEN current_date AND current_date + interval '90 days'",
    );
  if (input.expiry === 'any') conditions.push('item.expires_on IS NOT NULL');
  if (input.dateFrom)
    conditions.push(`item.document_date >= ${bind(input.dateFrom)}`);
  if (input.dateTo)
    conditions.push(`item.document_date <= ${bind(input.dateTo)}`);
  if (input.addedFrom)
    conditions.push(`item.created_at >= ${bind(input.addedFrom)}::date`);
  if (input.addedTo)
    conditions.push(
      `item.created_at < ${bind(input.addedTo)}::date + interval '1 day'`,
    );
  if (input.minSize !== undefined)
    conditions.push(`object.size_bytes >= ${bind(input.minSize)}`);
  if (input.maxSize !== undefined)
    conditions.push(`object.size_bytes <= ${bind(input.maxSize)}`);
  if (input.period === 'none') conditions.push(`${day()} IS NULL`);
  else if (input.period)
    conditions.push(
      `to_char(${day()},'${input.period.length === 4 ? 'YYYY' : 'YYYY-MM'}')=${bind(input.period)}`,
    );
  let snippet = 'NULL';
  if (input.q) {
    const term = bind(input.q);
    const words = `plainto_tsquery('simple',${term})`;
    const match = `to_tsvector('simple',job.content) @@ ${words}`;
    conditions.push(
      `(strpos(lower(concat_ws(' ',item.name,item.original_name,item.description,array_to_string(item.tags,' '))),lower(${term}))>0 OR ${match})`,
    );
    snippet = `CASE WHEN item.state='published' AND ${match}
      THEN ts_headline('simple',job.content,${words},'MaxFragments=1,MinWords=4,MaxWords=14,StartSel=[,StopSel=]') END`;
  }
  return { conditions, day, snippet };
}

/** Each statement owns its parameter list so every `$n` is used exactly as bound. */
function parameters() {
  const values: unknown[] = [];
  return { values, bind: (value: unknown) => `$${values.push(value)}` };
}

/** Month counters for the timeline; the selected period never narrows its own counters. */
export function periodsQuery(input: Filters) {
  const { values, bind } = parameters();
  const { conditions, day } = scopeOf({ ...input, period: undefined }, bind);
  return {
    text: `SELECT to_char(${day()},'YYYY-MM') AS period, count(*)::integer AS count ${catalog}
       WHERE ${conditions.join(' AND ')} GROUP BY 1 ORDER BY 1 DESC NULLS LAST`,
    values,
  };
}

/**
 * Catalog page. Expiring and organize views keep their own order; the chronological
 * order uses keyset pagination. Returns `undefined` for an unreadable cursor.
 */
export function listQuery(input: Filters) {
  const { values, bind } = parameters();
  const { conditions, day, snippet } = scopeOf(input, bind);
  const chronological =
    input.order === 'date' &&
    input.view !== 'expiring' &&
    input.view !== 'organize';
  if (!chronological) {
    const order =
      input.view === 'expiring'
        ? 'item.expires_on'
        : input.view === 'organize'
          ? 'item.created_at'
          : {
              recent: 'item.created_at DESC',
              date: 'item.created_at DESC',
              name: 'lower(item.name)',
              size: 'object.size_bytes DESC',
              type: 'item.mime,lower(item.name)',
            }[input.order];
    return {
      chronological,
      text: `SELECT ${fields}, ${snippet} AS snippet ${catalog}
         WHERE ${conditions.join(' AND ')} ORDER BY ${order},item.id DESC LIMIT ${pageSize + 1} OFFSET ${bind(input.offset)}`,
      values,
    };
  }
  // Keyset pagination keeps a stable order and lets the timeline jump to old periods.
  if (input.cursor) {
    const cursor = decodeCursor(input.cursor);
    if (!cursor) return undefined;
    const tail = `(item.created_at,item.id) < (${bind(cursor.c)}::timestamptz,${bind(cursor.id)}::uuid)`;
    conditions.push(
      cursor.d === null
        ? `(${day()} IS NULL AND ${tail})`
        : `(${day()} < ${bind(cursor.d)}::date OR (${day()} = ${bind(cursor.d)}::date AND ${tail}) OR ${day()} IS NULL)`,
    );
  } else if (input.from === 'none') conditions.push(`${day()} IS NULL`);
  else if (input.from)
    conditions.push(
      `(${day()} < (${bind(`${input.from}-01`)}::date + interval '1 month') OR ${day()} IS NULL)`,
    );
  return {
    chronological,
    text: `SELECT ${fields}, ${snippet} AS snippet, COALESCE(to_char(${day()},'YYYY-MM'),'none') AS period,
        to_char(${day()},'YYYY-MM-DD') AS "cursorDay", ${stamp} AS "cursorAt" ${catalog}
       WHERE ${conditions.join(' AND ')}
       ORDER BY ${day()} DESC NULLS LAST,item.created_at DESC,item.id DESC LIMIT ${chronologicalPageSize + 1}`,
    values,
  };
}

export function registerSearch(
  router: Router,
  { db, parse, requireAdmin, error }: DocumentServices,
) {
  const zones = new Map<string, boolean>([['UTC', true]]);
  // The browser and PostgreSQL may ship different time zone databases.
  async function readFilters(query: unknown) {
    const input = parse(filters, query);
    if (reviewViews.has(input.view) && input.view !== 'contributions')
      requireAdmin();
    if (input.criterion === 'added' && !zones.has(input.timeZone)) {
      const [known] = await db.query(
        'SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=$1) AS known',
        [input.timeZone],
      );
      if (zones.size > 200) zones.clear();
      zones.set(input.timeZone, Boolean(known?.known));
    }
    if (input.criterion === 'added' && !zones.get(input.timeZone))
      input.timeZone = 'UTC';
    return input;
  }

  router.get('/periods', async (req, res) => {
    const input = await readFilters(req.query);
    const { text, values } = periodsQuery(input);
    const rows: { period: string | null; count: number }[] = await db.query(
      text,
      values,
    );
    const body: DocumentPeriods = {
      months: rows.flatMap((row) =>
        row.period ? [{ period: row.period, count: row.count }] : [],
      ),
      undated: rows.find((row) => !row.period)?.count ?? 0,
    };
    res.json(body);
  });

  router.get('/', async (req, res) => {
    const input = await readFilters(req.query);
    const query = listQuery(input);
    if (!query)
      throw error(400, 'INVALID_INPUT', 'Vuelve a cargar la biblioteca.');
    if (!query.chronological) {
      const rows: DocumentItem[] = await db.query(query.text, query.values);
      res.json({
        items: rows.slice(0, pageSize),
        nextOffset: rows.length > pageSize ? input.offset + pageSize : null,
        nextCursor: null,
      });
      return;
    }
    const rows: (DocumentItem & {
      period: string;
      cursorDay: string | null;
      cursorAt: string;
    })[] = await db.query(query.text, query.values);
    const items = rows
      .slice(0, chronologicalPageSize)
      .map(({ cursorDay: _day, cursorAt: _at, ...item }) => item);
    const last = rows[chronologicalPageSize - 1];
    res.json({
      items,
      nextOffset: null,
      nextCursor:
        rows.length > chronologicalPageSize && last
          ? encodeCursor({ d: last.cursorDay, c: last.cursorAt, id: last.id })
          : null,
    });
  });
}

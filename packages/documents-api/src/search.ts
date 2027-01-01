import type { DocumentItem } from '@photos/shared';
import type { Router } from 'express';

import { filters } from './schemas.js';
import { fields, catalog, organizable, queues } from './catalog.js';
import type { DocumentServices } from './service.js';
export function registerSearch(
  router: Router,
  { db, parse, requireAdmin }: DocumentServices,
) {
  router.get('/', async (req, res) => {
    const input = parse(filters, req.query);
    if (['trash', 'review', 'removals'].includes(input.view)) requireAdmin();
    const values: unknown[] = [];
    const bind = (value: unknown) => `$${values.push(value)}`;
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
    if (input.view === 'expiring')
      conditions.push('item.expires_on IS NOT NULL');
    if (input.view === 'organize')
      conditions.push(organizable, queues[input.queue]);
    if (input.batch)
      conditions.push(`item.import_batch_id=${bind(input.batch)}`);
    if (input.view === 'favorites')
      conditions.push(
        'EXISTS (SELECT 1 FROM public.document_favorites WHERE document_id=item.id AND user_id=family_scope.actor())',
      );
    if (input.view === 'removals')
      conditions.push(
        "EXISTS (SELECT 1 FROM public.document_removals WHERE document_id=item.id AND state='pending')",
      );
    if (input.folder) conditions.push(`item.folder_id=${bind(input.folder)}`);
    if (input.format) conditions.push(`item.mime=${bind(input.format)}`);
    if (input.tag) conditions.push(`${bind(input.tag)}=ANY(item.tags)`);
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
    const order =
      input.view === 'expiring'
        ? 'item.expires_on'
        : input.view === 'organize'
          ? 'item.created_at'
          : {
              recent: 'item.created_at DESC',
              name: 'lower(item.name)',
              size: 'object.size_bytes DESC',
            }[input.order];
    const rows: DocumentItem[] = await db.query(
      `SELECT ${fields}, ${snippet} AS snippet ${catalog}
       WHERE ${conditions.join(' AND ')} ORDER BY ${order},item.id DESC LIMIT 31 OFFSET ${bind(input.offset)}`,
      values,
    );
    res.json({
      items: rows.slice(0, 30),
      nextOffset: rows.length > 30 ? input.offset + 30 : null,
    });
  });
}

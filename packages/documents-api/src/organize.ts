import type {
  DocumentDuplicate,
  DocumentOrganizeQueue,
  DocumentOrganizeSummary,
} from '@photos/shared';
import type { Router } from 'express';

import { catalog, fields, organizable, queues } from './catalog.js';
import { nameStem, uuid } from './schemas.js';
import type { DocumentServices } from './service.js';

const base = `${catalog} WHERE item.trashed_at IS NULL AND item.archived_at IS NULL AND ${organizable}`;

export function registerOrganize(
  router: Router,
  { db, parse, document }: DocumentServices,
) {
  router.get('/organize/summary', async (_req, res) => {
    const names = Object.keys(queues) as DocumentOrganizeQueue[];
    const [row] = await db.query(
      `SELECT count(*)::int AS total, ${names
        .map(
          (queue) =>
            `count(*) FILTER (WHERE ${queues[queue]})::int AS "${queue}"`,
        )
        .join(', ')} ${base}`,
    );
    const batches = await db.query(
      `SELECT batch.id, batch.label, batch.created_at AS "createdAt",
        count(item.id)::int AS total,
        count(item.id) FILTER (WHERE item.organization='pending')::int AS pending
       FROM public.document_import_batches batch
       JOIN family_scope.documents item ON item.import_batch_id=batch.id
       WHERE batch.owner_id=family_scope.owner() AND item.trashed_at IS NULL AND ${organizable}
       GROUP BY batch.id ORDER BY batch.created_at DESC LIMIT 12`,
    );
    const { total, ...counts } = row;
    const summary: DocumentOrganizeSummary = { total, counts, batches };
    res.json(summary);
  });

  // Suggestions only: nothing is merged or deleted, and only visible documents are compared.
  router.get('/:id/duplicates', async (req, res) => {
    const item = await document(db, parse(uuid, req.params.id));
    const rows: DocumentDuplicate[] = await db.query(
      `SELECT ${fields}, NULL AS snippet,
        CASE WHEN item.sha256=$2 THEN 'exact' ELSE 'name' END AS match
       ${catalog}
       WHERE item.id<>$1 AND item.trashed_at IS NULL AND item.state='published'
        AND (item.sha256=$2 OR ${nameStem('item.name')}=${nameStem('$3::text')})
       ORDER BY item.sha256=$2 DESC, item.created_at LIMIT 20`,
      [item.id, item.sha256, item.name],
    );
    res.json(rows);
  });
}

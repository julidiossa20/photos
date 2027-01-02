import { randomUUID } from 'node:crypto';
import type {
  ApplicationId,
  ReceiptLink,
  ReceiptLinkOutcome,
  ReceiptLinkReason,
} from '@photos/shared';
import type { Router } from 'express';
import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import { uuid } from './schemas.js';
import type { HomeServices } from './service.js';

type Query = Pick<EntityManager, 'query'>;
/** Identity and access already resolved on the server for the current request. */
export type ReceiptScope = {
  owner: string;
  actor: string;
  authenticated: string;
  applications: readonly ApplicationId[];
};

const tables = { bill: 'bills', movement: 'movements' } as const;

class LinkRefused extends Error {
  constructor(readonly reason: ReceiptLinkReason) {
    super(reason);
  }
}

/** Whether the person may attach a receipt to this Home record right now. */
export async function receiptTargetState(
  db: Query,
  scope: ReceiptScope,
  target: ReceiptLink,
): Promise<'ok' | 'access_denied' | 'target_missing'> {
  if (
    !scope.applications.includes('home') ||
    !scope.applications.includes('documents')
  )
    return 'access_denied';
  const rows = await db.query(
    `SELECT 1 FROM home.${tables[target.kind]} WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL`,
    [scope.owner, target.id],
  );
  return rows.length ? 'ok' : 'target_missing';
}

async function attach(
  manager: Query,
  scope: ReceiptScope,
  target: ReceiptLink,
  documentId: string,
) {
  const state = await receiptTargetState(manager, scope, target);
  if (state !== 'ok') throw new LinkRefused(state);
  const [document]: { state: string; trashed: boolean }[] = await manager.query(
    'SELECT state,trashed_at IS NOT NULL AS trashed FROM public.documents WHERE owner_id=$1 AND id=$2',
    [scope.owner, documentId],
  );
  if (!document || document.trashed) throw new LinkRefused('document_missing');
  if (document.state !== 'published') throw new LinkRefused('document_pending');
  // Same visibility rule as a manual link from the Home form.
  const visible = await manager.query(
    "SELECT 1 FROM family_scope.documents WHERE id=$1 AND state='published' AND trashed_at IS NULL",
    [documentId],
  );
  if (!visible.length) throw new LinkRefused('access_denied');
  const table = tables[target.kind];
  const changed = await manager.query(
    `WITH changed AS (UPDATE home.${table} SET document_id=$3
      WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL AND document_id IS DISTINCT FROM $3 RETURNING id)
      SELECT id FROM changed`,
    [scope.owner, target.id, documentId],
  );
  if (changed.length)
    await manager.query(
      'INSERT INTO home.activity(owner_id,actor_id,effective_id,entity,resource_id,operation) VALUES($1,$2,$3,$4,$5,$6)',
      [
        scope.owner,
        scope.authenticated,
        scope.actor,
        table,
        target.id,
        'document_linked',
      ],
    );
  await manager.query(
    'DELETE FROM home.receipt_links WHERE owner_id=$1 AND document_id=$2 AND target_kind=$3 AND target_id=$4',
    [scope.owner, documentId, target.kind, target.id],
  );
}

/**
 * Links a receipt to a bill or movement inside the caller's transaction. A
 * refused or failed link is rolled back to a savepoint and kept as one pending
 * row per document and record, so the document stays in Documents and a retry
 * never duplicates links.
 */
export async function linkReceipt(
  manager: Query,
  scope: ReceiptScope,
  target: ReceiptLink,
  documentId: string,
  uploadId: string | null = null,
): Promise<ReceiptLinkOutcome> {
  await manager.query('SAVEPOINT home_receipt_link');
  try {
    await attach(manager, scope, target, documentId);
    await manager.query('RELEASE SAVEPOINT home_receipt_link');
    return { ...target, status: 'linked' };
  } catch (failure) {
    await manager.query('ROLLBACK TO SAVEPOINT home_receipt_link');
    await manager.query('RELEASE SAVEPOINT home_receipt_link');
    const reason = failure instanceof LinkRefused ? failure.reason : 'failed';
    const [pending]: { id: string }[] = await manager.query(
      `INSERT INTO home.receipt_links(id,owner_id,document_id,target_kind,target_id,upload_id,reason,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT(owner_id,document_id,target_kind,target_id)
       DO UPDATE SET reason=excluded.reason,updated_at=now() RETURNING id`,
      [
        randomUUID(),
        scope.owner,
        documentId,
        target.kind,
        target.id,
        uploadId,
        reason,
        scope.actor,
      ],
    );
    if (!pending) throw failure;
    return { ...target, status: 'pending', pendingId: pending.id, reason };
  }
}

/** Movement receipts, pending links and their retry from Home. */
export function registerReceipts(
  router: Router,
  { db, scope, parse, missing, log, reference }: HomeServices,
) {
  // Links the receipt only, like bills, so amounts and payments stay untouched.
  router.put('/movements/:id/document', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const { document_id } = parse(
      z.strictObject({ document_id: uuid.nullable() }),
      req.body,
    );
    await db.transaction(async (manager) => {
      await reference(manager, 'documents', document_id);
      const [result] = await manager.query(
        'WITH changed AS (UPDATE home.movements SET document_id=$3 WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING id) SELECT id FROM changed',
        [scope().owner, id, document_id],
      );
      if (!result) throw missing();
      await log(
        manager,
        'movements',
        id,
        document_id ? 'document_linked' : 'document_unlinked',
      );
    });
    res.sendStatus(204);
  });
  router.get('/receipt-links', async (_req, res) => {
    const { owner, applications } = scope();
    if (!applications.includes('documents')) {
      res.json([]);
      return;
    }
    res.json(
      await db.query(
        `SELECT link.id,link.target_kind AS kind,link.target_id AS target,link.reason,
          link.updated_at AS "updatedAt",doc.name AS document,
          COALESCE(bill.name,movement.description) AS record
        FROM home.receipt_links link
        LEFT JOIN family_scope.documents doc ON doc.id=link.document_id
        LEFT JOIN home.bills bill ON link.target_kind='bill' AND bill.owner_id=link.owner_id AND bill.id=link.target_id
        LEFT JOIN home.movements movement ON link.target_kind='movement' AND movement.owner_id=link.owner_id AND movement.id=link.target_id
        WHERE link.owner_id=$1 ORDER BY link.created_at,link.id LIMIT 200`,
        [owner],
      ),
    );
  });
  router.post('/receipt-links/:id/retry', async (req, res) => {
    const id = parse(uuid, req.params.id);
    parse(z.strictObject({}), req.body ?? {});
    const outcome = await db.transaction(async (manager) => {
      const current = scope();
      const [row]: {
        kind: ReceiptLink['kind'];
        target: string;
        document: string;
        upload: string | null;
      }[] = await manager.query(
        `SELECT target_kind AS kind,target_id AS target,document_id AS document,upload_id AS upload
          FROM home.receipt_links WHERE owner_id=$1 AND id=$2 FOR UPDATE`,
        [current.owner, id],
      );
      if (!row) throw missing();
      return linkReceipt(
        manager,
        current,
        { kind: row.kind, id: row.target },
        row.document,
        row.upload,
      );
    });
    res.json(outcome);
  });
  // The document stays in Documents; only the pending link is forgotten.
  router.delete('/receipt-links/:id', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const [removed] = await db.query(
      'WITH removed AS (DELETE FROM home.receipt_links WHERE owner_id=$1 AND id=$2 RETURNING id) SELECT id FROM removed',
      [scope().owner, id],
    );
    if (!removed) throw missing();
    res.sendStatus(204);
  });
}

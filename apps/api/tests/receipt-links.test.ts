import { linkReceipt, type ReceiptScope } from '@photos/home-api';
import { expect, it } from 'vitest';

const owner = '00000000-0000-4000-8000-000000000001';
const bill = '00000000-0000-4000-8000-0000000000b1';
const receipt = '00000000-0000-4000-8000-0000000000d1';
const scope: ReceiptScope = {
  owner,
  actor: 'member',
  authenticated: 'member',
  applications: ['home', 'documents'],
};

type State = {
  bills: Map<string, { document_id: string | null }>;
  documents: Map<string, { state: string; visible: boolean }>;
  pending: Map<string, { id: string; reason: string }>;
  activity: string[];
};

/** Enough SQL for the link statements, with savepoints restoring state. */
function fakeDatabase(options: { failActivity?: boolean } = {}) {
  let state: State = {
    bills: new Map([[bill, { document_id: null }]]),
    documents: new Map([[receipt, { state: 'published', visible: true }]]),
    pending: new Map(),
    activity: [],
  };
  let saved: State | undefined;
  const clone = (value: State): State => ({
    bills: new Map([...value.bills].map(([k, v]) => [k, { ...v }])),
    documents: new Map([...value.documents].map(([k, v]) => [k, { ...v }])),
    pending: new Map([...value.pending].map(([k, v]) => [k, { ...v }])),
    activity: [...value.activity],
  });
  const key = (params: unknown[]) => params.slice(0, 4).join('|');
  const query = async (sql: string, params: unknown[] = []) => {
    if (sql.startsWith('SAVEPOINT')) saved = clone(state);
    else if (sql.startsWith('ROLLBACK TO') && saved) state = clone(saved);
    else if (sql.startsWith('RELEASE')) return [];
    else if (sql.includes('FROM home.bills'))
      return params[0] === owner && state.bills.has(String(params[1]))
        ? [{ '?column?': 1 }]
        : [];
    else if (sql.includes('FROM public.documents')) {
      const document = state.documents.get(String(params[1]));
      return document ? [{ state: document.state, trashed: false }] : [];
    } else if (sql.includes('FROM family_scope.documents'))
      return state.documents.get(String(params[0]))?.visible ? [{}] : [];
    else if (sql.includes('UPDATE home.bills')) {
      const row = state.bills.get(String(params[1]));
      if (!row || row.document_id === params[2]) return [];
      row.document_id = String(params[2]);
      return [{ id: params[1] }];
    } else if (sql.includes('INSERT INTO home.activity')) {
      if (options.failActivity) throw new Error('activity unavailable');
      state.activity.push(String(params[5]));
    } else if (sql.includes('DELETE FROM home.receipt_links'))
      state.pending.delete(key(params));
    else if (sql.includes('INSERT INTO home.receipt_links')) {
      const id = key(params.slice(1));
      const current = state.pending.get(id) ?? { id: String(params[0]) };
      state.pending.set(id, { ...current, reason: String(params[6]) });
      return [{ id: state.pending.get(id)?.id }];
    } else throw new Error(`Unexpected SQL: ${sql}`);
    return [];
  };
  return { manager: { query } as never, state: () => state };
}

const target = { kind: 'bill', id: bill } as const;

it('links the uploaded receipt and does not log again on a retry', async () => {
  const db = fakeDatabase();
  await expect(
    linkReceipt(db.manager, scope, target, receipt, 'upload-1'),
  ).resolves.toEqual({ ...target, status: 'linked' });
  await expect(
    linkReceipt(db.manager, scope, target, receipt, 'upload-1'),
  ).resolves.toEqual({ ...target, status: 'linked' });
  expect(db.state().bills.get(bill)?.document_id).toBe(receipt);
  expect(db.state().activity).toEqual(['document_linked']);
  expect(db.state().pending.size).toBe(0);
});

it('keeps one pending link when the person cannot use Home', async () => {
  const db = fakeDatabase();
  const member = { ...scope, applications: ['documents'] as const };
  const first = await linkReceipt(db.manager, member, target, receipt);
  const again = await linkReceipt(db.manager, member, target, receipt);
  expect(first).toMatchObject({ status: 'pending', reason: 'access_denied' });
  expect(again).toEqual(first);
  expect(db.state().pending.size).toBe(1);
  expect(db.state().bills.get(bill)?.document_id).toBeNull();
});

it('links a pending receipt on retry once the document is published', async () => {
  const db = fakeDatabase();
  const stored = db.state().documents.get(receipt);
  if (stored) stored.state = 'pending';
  const pending = await linkReceipt(db.manager, scope, target, receipt);
  expect(pending).toMatchObject({
    status: 'pending',
    reason: 'document_pending',
  });
  const published = db.state().documents.get(receipt);
  if (published) published.state = 'published';
  await expect(
    linkReceipt(db.manager, scope, target, receipt),
  ).resolves.toMatchObject({ status: 'linked' });
  expect(db.state().pending.size).toBe(0);
  expect(db.state().bills.get(bill)?.document_id).toBe(receipt);
});

it('rolls back a half-made link and keeps it pending', async () => {
  const db = fakeDatabase({ failActivity: true });
  await expect(
    linkReceipt(db.manager, scope, target, receipt),
  ).resolves.toMatchObject({ status: 'pending', reason: 'failed' });
  expect(db.state().bills.get(bill)?.document_id).toBeNull();
  expect(db.state().activity).toEqual([]);
});

it('reports a missing record without touching other bills', async () => {
  const db = fakeDatabase();
  const missing = { kind: 'bill', id: receipt } as const;
  await expect(
    linkReceipt(db.manager, scope, missing, receipt),
  ).resolves.toMatchObject({ status: 'pending', reason: 'target_missing' });
  expect(db.state().bills.get(bill)?.document_id).toBeNull();
});

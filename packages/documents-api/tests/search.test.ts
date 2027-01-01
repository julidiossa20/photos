import { describe, expect, it } from 'vitest';
import { filters } from '../src/schemas.ts';
import { listQuery, periodsQuery } from '../src/search.ts';

const cursor = (d: string | null) =>
  Buffer.from(
    JSON.stringify({
      d,
      c: '2027-01-05T10:00:00.000000Z',
      id: '00000000-0000-4000-8000-000000000001',
    }),
  ).toString('base64url');

/** PostgreSQL rejects a statement whose parameters are bound but never referenced. */
function expectConsistent(query?: { text: string; values: unknown[] }) {
  expect(query).toBeDefined();
  const used = new Set(
    [...(query?.text ?? '').matchAll(/\$(\d+)/g)].map((match) =>
      Number(match[1]),
    ),
  );
  const bound = query?.values.map((_, index) => index + 1) ?? [];
  expect([...used].sort((a, b) => a - b)).toEqual(bound);
}

const views = [
  'library',
  'favorites',
  'expiring',
  'archive',
  'recent',
  'organize',
] as const;
const positions = [
  {},
  { from: '2027-01' },
  { from: 'none' },
  { cursor: cursor('2027-01-05') },
  { cursor: cursor(null) },
  { period: '2027' },
];

describe('document search statements', () => {
  it('uses every bound parameter for each view, criterion, order and position', () => {
    for (const view of views)
      for (const criterion of ['document', 'added', 'expiry'] as const)
        for (const order of ['date', 'recent', 'name'] as const)
          for (const position of positions) {
            const input = filters.parse({
              view,
              criterion,
              order,
              ...position,
            });
            expectConsistent(listQuery(input));
            expectConsistent(periodsQuery(input));
          }
  });

  it('keeps favorites and expiring valid with combined filters', () => {
    for (const view of ['favorites', 'expiring'] as const) {
      const input = filters.parse({
        view,
        order: 'date',
        criterion: 'document',
        q: 'factura',
        folder: '00000000-0000-4000-8000-000000000002',
        subfolders: '1',
        tag: 'hogar',
        expiry: 'soon',
        dateFrom: '2026-01-01',
        addedTo: '2027-12-31',
        minSize: '10',
      });
      expectConsistent(listQuery(input));
      expectConsistent(periodsQuery(input));
    }
  });

  it('binds the time zone only for the added-date criterion', () => {
    const added = filters.parse({
      view: 'favorites',
      order: 'date',
      criterion: 'added',
      timeZone: 'Europe/Madrid',
    });
    expect(listQuery(added)?.values).toContain('Europe/Madrid');
    expect(listQuery(filters.parse({ view: 'expiring' }))?.values).toEqual([0]);
  });

  it('orders expiring documents by expiry even when the date order is requested', () => {
    const query = listQuery(filters.parse({ view: 'expiring', order: 'date' }));
    expect(query?.chronological).toBe(false);
    expect(query?.text).toContain('ORDER BY item.expires_on,item.id DESC');
  });

  it('rejects an unreadable cursor', () => {
    expect(
      listQuery(filters.parse({ order: 'date', cursor: 'broken' })),
    ).toBeUndefined();
  });
});

import type { DocumentItem } from '@photos/shared';
import { describe, expect, it } from 'vitest';
import { groupByMonth } from './LibraryHome';

const item = (id: string, createdAt: string) =>
  ({ id, createdAt }) as DocumentItem;

describe('groupByMonth', () => {
  it('groups consecutive recent documents under a capitalised month', () => {
    const groups = groupByMonth([
      item('a', '2027-01-20T10:00:00'),
      item('b', '2027-01-03T10:00:00'),
      item('c', '2026-12-31T10:00:00'),
    ]);
    expect(groups.map((group) => group.label)).toEqual([
      'Enero de 2027',
      'Diciembre de 2026',
    ]);
    expect(groups[0]?.items.map((entry) => entry.id)).toEqual(['a', 'b']);
  });
});

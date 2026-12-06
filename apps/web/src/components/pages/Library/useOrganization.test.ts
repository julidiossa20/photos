// @vitest-environment jsdom
import type { OrganizationEntry, OrganizationPage } from '@photos/shared';
import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import { useOrganization } from './useOrganization';

function entry(id: string, name = id): OrganizationEntry {
  return {
    id,
    name,
    kind: 'album',
    description: null,
    folderId: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    coverId: null,
    customCoverId: null,
    count: 0,
    albumCount: 0,
    folderCount: 0,
    path: [],
  };
}

function page(
  items: OrganizationEntry[],
  nextOffset: number | null,
): OrganizationPage {
  return { breadcrumbs: [], items, nextOffset };
}

it('deduplica páginas superpuestas, avanza el desplazamiento y permite volver a la primera página', async () => {
  const list = vi
    .spyOn(api, 'listOrganization')
    .mockResolvedValueOnce(page([entry('a'), entry('b')], 40))
    .mockResolvedValueOnce(page([entry('b', 'Renombrado'), entry('c')], 80))
    .mockResolvedValueOnce(page([entry('c')], 120))
    .mockResolvedValueOnce(page([entry('d')], null))
    .mockResolvedValueOnce(page([entry('c'), entry('new')], null));
  const { result, unmount } = renderHook(() => useOrganization({}));
  try {
    await waitFor(() => expect(result.current.loading).toBe(false));
    for (const offset of [40, 80, 120]) {
      act(() => result.current.loadMore());
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(list).toHaveBeenLastCalledWith(
        expect.objectContaining({ offset }),
        expect.any(AbortSignal),
      );
    }
    expect(
      result.current.page?.items.map(({ id, name }) => [id, name]),
    ).toEqual([
      ['a', 'a'],
      ['b', 'Renombrado'],
      ['c', 'c'],
      ['d', 'd'],
    ]);
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.page?.items.map(({ id }) => id)).toEqual([
      'c',
      'new',
    ]);
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ offset: 0 }),
      expect.any(AbortSignal),
    );
  } finally {
    unmount();
    list.mockRestore();
  }
});

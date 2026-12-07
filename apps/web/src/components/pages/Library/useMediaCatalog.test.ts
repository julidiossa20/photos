// @vitest-environment jsdom
import type { MediaItem, MediaSearch } from '@photos/shared';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import { useMediaCatalog } from './useMediaCatalog';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('reconstruye el orden y el cursor tras cambiar un año o mes y permite recuperar la lectura', async () => {
  const search: MediaSearch = { need: 'album' };
  const photo = (id: string, value: string) =>
    ({
      id,
      partialCapture: {
        value,
        precision: value.length === 4 ? 'year' : 'month',
      },
    }) as MediaItem;
  const first = photo('a', '2018-11');
  const old = photo('b', '2005-04');
  const changed = photo('b', '2020');
  const last = photo('c', '1993');
  const cursor = { id: first.id, sortAt: '2018-11-01' };
  const newCursor = { id: changed.id, sortAt: '2020-01-01' };
  const list = vi
    .spyOn(api, 'listMedia')
    .mockResolvedValueOnce({ items: [first], nextCursor: cursor })
    .mockResolvedValueOnce({ items: [old], nextCursor: null })
    .mockRejectedValueOnce(new Error('sin conexión'))
    .mockResolvedValueOnce({ items: [changed], nextCursor: newCursor })
    .mockResolvedValueOnce({ items: [first], nextCursor: cursor })
    .mockResolvedValueOnce({ items: [last], nextCursor: null });
  const { result } = renderHook(() =>
    useMediaCatalog('library', undefined, search, undefined, 'all'),
  );
  await waitFor(() => expect(result.current.page?.items).toEqual([first]));
  await act(() => result.current.loadMore());
  expect(result.current.page?.items).toEqual([first, old]);
  await act(() => result.current.revalidate());
  expect(result.current.revalidationError).toContain('Inténtalo de nuevo');
  expect(result.current.page?.items).toEqual([first, old]);
  await act(() => result.current.revalidate());
  expect(list.mock.calls[4]?.[0]).toEqual(newCursor);
  expect(result.current.page?.items).toEqual([changed, first]);
  await act(() => result.current.loadMore());
  expect(result.current.page?.items).toEqual([changed, first, last]);
});

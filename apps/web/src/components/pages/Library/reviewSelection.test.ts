import type { MediaCursor, MediaItem } from '@photos/shared';
import { describe, expect, it, vi } from 'vitest';
import { collectReviewSelection, runReviewBatches } from './reviewSelection';

const item = (id: number) =>
  ({
    id: String(id),
    review: { revision: 3, state: 'pending', reviewedAt: null },
  }) as MediaItem;

describe('Selección de Organizar', () => {
  it.each([500, 1000])(
    'fija %s archivos de varias páginas y los aplica en lotes acotados',
    async (size) => {
      const fetch = vi.fn(async (cursor?: MediaCursor) => {
        const start = Number(cursor?.id ?? 0);
        const end = Math.min(start + 100, size);
        return {
          items: Array.from({ length: end - start }, (_, index) =>
            item(start + index),
          ),
          nextCursor:
            end < size ? { id: String(end), sortAt: '2025-01-01' } : null,
        };
      });
      const selected = await collectReviewSelection(fetch);
      expect(selected?.size).toBe(size);
      const apply = vi.fn(async () => {});
      await runReviewBatches(
        [...(selected?.entries() ?? [])],
        () => false,
        apply,
      );
      expect(fetch).toHaveBeenCalledTimes(size / 100);
      expect(apply).toHaveBeenCalledTimes(size / 100);
      expect(apply).toHaveBeenNthCalledWith(
        1,
        expect.arrayContaining([['0', 3]]),
      );
    },
  );

  it('detiene entre lotes y reintenta solo los pendientes tras un error', async () => {
    const original = Array.from({ length: 500 }, (_, id) => id);
    const completed = new Set<number>();
    let stop = false;
    await runReviewBatches(
      original,
      () => stop,
      async (batch) => {
        for (const id of batch) completed.add(id);
        stop = true;
      },
    );
    expect(completed.size).toBe(100);
    const pending = () => original.filter((id) => !completed.has(id));
    const apply = async (batch: number[]) => {
      for (const id of batch) {
        expect(completed.has(id)).toBe(false);
        completed.add(id);
      }
    };
    await expect(
      runReviewBatches(
        pending(),
        () => false,
        async (batch) => {
          if (batch.includes(300)) throw new Error('red');
          await apply(batch);
        },
      ),
    ).rejects.toThrow('red');
    expect(completed.size).toBe(300);
    await runReviewBatches(pending(), () => false, apply);
    expect(completed.size).toBe(500);
  });
});

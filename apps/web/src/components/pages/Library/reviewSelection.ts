import { type MediaCursor, type MediaPage, reviewLimit } from '@photos/shared';

export const reviewSelectionLimit = 1000;

export async function collectReviewSelection(
  load: (cursor?: MediaCursor) => Promise<MediaPage>,
) {
  const items = new Map<string, number>();
  let cursor: MediaCursor | null = null;
  do {
    const page = await load(cursor ?? undefined);
    for (const item of page.items)
      if (!items.has(item.id)) items.set(item.id, item.review?.revision ?? 0);
    cursor = page.nextCursor;
    if (
      items.size > reviewSelectionLimit ||
      (cursor && items.size === reviewSelectionLimit)
    )
      return null;
  } while (cursor);
  return items;
}

export async function runReviewBatches<T>(
  targets: T[],
  stopped: () => boolean,
  run: (batch: T[]) => Promise<void>,
) {
  for (
    let start = 0;
    start < targets.length && !stopped();
    start += reviewLimit
  )
    await run(targets.slice(start, start + reviewLimit));
}

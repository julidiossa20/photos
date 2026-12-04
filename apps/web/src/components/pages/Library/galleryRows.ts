import type { MediaItem } from '@photos/shared';

const gap = 4;
const ratio = (item: Pick<MediaItem, 'width' | 'height'>) =>
  item.width && item.height
    ? Math.max(0.35, Math.min(3, item.width / item.height))
    : 1;

export function galleryRows<T extends Pick<MediaItem, 'width' | 'height'>>(
  items: readonly T[],
  width: number,
  target: number,
) {
  const result: { items: { item: T; width: number }[]; height: number }[] = [];
  let pending: T[] = [];
  let total = 0;
  function flush(justified: boolean) {
    if (!pending.length) return;
    const space = Math.max(1, width - gap * (pending.length - 1));
    const fit = space / total;
    const height = justified ? fit : Math.min(fit, target);
    result.push({
      items: pending.map((item) => ({ item, width: height * ratio(item) })),
      height,
    });
    pending = [];
    total = 0;
  }
  for (const item of items) {
    const next = ratio(item);
    const space = width - gap * pending.length;
    if (
      pending.length &&
      (total + next) * target > space &&
      Math.abs(target - (space + gap) / total) <
        Math.abs(target - space / (total + next))
    )
      flush(true);
    pending.push(item);
    total += next;
    if (total * target + gap * (pending.length - 1) >= width) flush(true);
  }
  flush(false);
  return result;
}

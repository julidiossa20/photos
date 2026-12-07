import type {
  MediaCursor,
  MediaSearch,
  MediaTimelineScope,
  ReviewState,
} from '@photos/shared';
import { api } from '../../../services/api';

type ReviewEntry = { id: string; cursor?: MediaCursor | null };
export type ReviewNavigation = {
  filter?: { search: MediaSearch; period: MediaTimelineScope };
  entries: ReviewEntry[];
  index: number;
  processed: number;
  undo?: { id: string; name: string; state: ReviewState; revision: number };
};

let lastPosition = Promise.resolve();

export function saveQueuePosition(id: string, active: () => boolean) {
  const saved = lastPosition.then(() => {
    if (active()) return api.saveReviewPosition(id);
  });
  lastPosition = saved.catch(() => {});
  return saved;
}

export async function nextFilteredReview(
  filter: NonNullable<ReviewNavigation['filter']>,
  cursor?: MediaCursor,
  signal?: AbortSignal,
) {
  const page = await api.listMedia(
    cursor,
    signal,
    'library',
    undefined,
    filter.search,
    undefined,
    filter.period,
    { limit: 1 },
  );
  const item = page.items[0];
  return item ? { id: item.id, cursor: page.nextCursor } : undefined;
}

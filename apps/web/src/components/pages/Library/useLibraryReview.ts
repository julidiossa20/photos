import {
  type MediaSearch,
  type MediaTimelineScope,
  type MediaView,
  type ReviewState,
  reviewLimit,
} from '@photos/shared';
import { useRef, useState } from 'react';
import { type useLocation, useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { nextFilteredReview, type ReviewNavigation } from './reviewNavigation';
import {
  collectReviewSelection,
  reviewSelectionLimit,
  runReviewBatches,
} from './reviewSelection';
import type { MediaPage } from '@photos/shared';
import type { RefObject } from 'react';
export function useLibraryReview({
  view,
  albumId,
  search,
  catalogPeriod,
  revalidate,
  locationSearch,
  state,
  ids,
  page,
  selected,
  selectionRevisions,
  setBusy,
  setSelectionError,
  setSelected,
  setSelecting,
  setAlbumFeedback,
}: {
  view: MediaView;
  albumId?: string;
  search: MediaSearch;
  catalogPeriod?: MediaTimelineScope;
  revalidate: () => Promise<void>;
  locationSearch: string;
  state: ReturnType<typeof useLocation>['state'];
  ids: string[];
  page?: MediaPage;
  selected: string[];
  selectionRevisions: RefObject<Map<string, number>>;
  setBusy: (value: boolean) => void;
  setSelectionError: (message: string) => void;
  setSelected: (ids: string[]) => void;
  setSelecting: (value: boolean) => void;
  setAlbumFeedback: (message: string) => void;
}) {
  const navigate = useNavigate();
  const stopReview = useRef(false);
  const [batchProgress, setBatchProgress] = useState<{
    done: number;
    total: number;
  }>();
  async function selectResults() {
    setBusy(true);
    setSelectionError('');
    try {
      const result = await collectReviewSelection((cursor) =>
        api.listMedia(
          cursor,
          undefined,
          view,
          albumId,
          search,
          undefined,
          catalogPeriod,
          { limit: reviewLimit },
        ),
      );
      if (!result) {
        setSelectionError(
          `Hay más de ${reviewSelectionLimit} resultados. Reduce la búsqueda por fecha u otro filtro.`,
        );
        return;
      }
      selectionRevisions.current = result;
      setSelected([...result.keys()]);
    } catch (failure) {
      setSelectionError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function startFilteredReview() {
    setBusy(true);
    setSelectionError('');
    const filter = { search, period: catalogPeriod ?? 'all' } as const;
    try {
      const entry = await nextFilteredReview(filter);
      if (!entry) {
        await revalidate();
        return;
      }
      const reviewNavigation: ReviewNavigation = {
        filter,
        entries: [entry],
        index: 0,
        processed: 0,
      };
      navigate(`/library${locationSearch}`, {
        replace: true,
        state: {
          ...state,
          restoreId: entry.id,
          restoreNeighbor: ids[1],
          restoreDepth: ids.length,
          scroll: window.scrollY,
        },
      });
      navigate(`/library/${entry.id}?queue=1`, {
        state: { search: locationSearch, galleryEntry: true, reviewNavigation },
      });
    } catch (failure) {
      setSelectionError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function updateReview(state: ReviewState) {
    const revisions = new Map(
      page?.items.map((item) => [item.id, item.review?.revision ?? 0]),
    );
    const targets = selected.map((id) => ({
      id,
      revision: selectionRevisions.current.get(id) ?? revisions.get(id) ?? 0,
    }));
    setBusy(true);
    setSelectionError('');
    setAlbumFeedback('');
    stopReview.current = false;
    setBatchProgress({ done: 0, total: targets.length });
    const pending = new Set(targets.map(({ id }) => id));
    let completed = 0;
    let conflicts = 0;
    let unavailable = 0;
    try {
      await runReviewBatches(
        targets,
        () => stopReview.current,
        async (batch) => {
          const { items } = await api.updateReview({
            state,
            targets: batch,
          });
          for (const { id, status } of items) {
            if (status === 'conflict') conflicts++;
            else {
              pending.delete(id);
              if (status === 'unavailable') unavailable++;
              else completed++;
            }
          }
          setBatchProgress({
            done: completed + conflicts + unavailable,
            total: targets.length,
          });
          const stale = items
            .filter(({ status }) => status === 'conflict')
            .map(({ id }) => id);
          if (stale.length) {
            const current = await api.listMedia(
              undefined,
              undefined,
              'library',
              undefined,
              {},
              undefined,
              undefined,
              {
                only: stale,
                limit: stale.length,
              },
            );
            for (const item of current.items)
              selectionRevisions.current.set(
                item.id,
                item.review?.revision ?? 0,
              );
          }
        },
      );
      if (conflicts || unavailable)
        setSelectionError(
          `${conflicts} archivos cambiaron y ${unavailable} ya no están disponibles. Actualiza la selección antes de reintentar.`,
        );
    } catch (failure) {
      setSelectionError(errorMessage(failure));
    } finally {
      setSelected([...pending]);
      if (!pending.size) setSelecting(false);
      setAlbumFeedback(
        `${completed} de ${targets.length} archivos procesados. ${pending.size} ${pending.size === 1 ? 'queda' : 'quedan'} en la selección.`,
      );
      setBatchProgress(undefined);
      setBusy(false);
      if (completed || conflicts || unavailable) void revalidate();
    }
  }
  return {
    selectResults,
    startFilteredReview,
    updateReview,
    batchProgress,
    stopBatch: () => {
      stopReview.current = true;
    },
  };
}

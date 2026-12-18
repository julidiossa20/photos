import type { MediaSearch } from '@photos/shared';

export const needLabels = {
  album: 'Sin álbum',
  capture: 'Sin fecha de captura',
  tags: 'Sin etiquetas',
  location: 'Sin ubicación',
};

export const reviewLabels = {
  pending: 'Pendientes de revisar',
  reviewed: 'Revisados',
  deferred: 'Omitidos',
};

export function reviewTitle(search: MediaSearch) {
  return search.need
    ? needLabels[search.need]
    : search.review
      ? reviewLabels[search.review]
      : undefined;
}

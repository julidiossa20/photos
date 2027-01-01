import {
  isMonthDay,
  type MediaTag,
  type Presentation,
  type PresentationSearch,
  presentationSearchSchema,
} from '@photos/shared';

export type SearchKind = PresentationSearch['kind'];

export type SearchDraft = {
  kind: SearchKind;
  from: string;
  to: string;
  recurringFrom: string;
  recurringTo: string;
  month: number;
  day: string;
  collection: { id: string; name: string } | null;
  tags: MediaTag[];
  q: string;
};

const asTag = ({ id, name }: { id: string; name: string }): MediaTag => ({
  id,
  name,
  count: 0,
  revision: 0,
});

/** Editable state of the search, seeded from a saved search when present. */
export function searchDraft(
  search: PresentationSearch | undefined,
  today: string,
): SearchDraft {
  const draft: SearchDraft = {
    kind: search?.kind ?? 'range',
    from: today,
    to: today,
    recurringFrom: today.slice(5),
    recurringTo: today.slice(5),
    month: Number(today.slice(5, 7)),
    day: today.slice(5),
    collection: null,
    tags: [],
    q: '',
  };
  switch (search?.kind) {
    case 'range':
      return { ...draft, from: search.from, to: search.to };
    case 'recurring':
      return { ...draft, recurringFrom: search.from, recurringTo: search.to };
    case 'month':
      return { ...draft, month: search.month };
    case 'day':
      return { ...draft, day: search.day };
    case 'folder':
    case 'album':
      return {
        ...draft,
        collection: { id: search.collection, name: search.name ?? '' },
      };
    case 'tags':
      return { ...draft, tags: search.tags.map(asTag) };
    case 'manual':
      return { ...draft, q: search.q };
    default:
      return draft;
  }
}

/** Search sent to the server, or null while the criterion is incomplete. */
export function buildSearch(draft: SearchDraft): PresentationSearch | null {
  const candidate = (() => {
    switch (draft.kind) {
      case 'range':
        return { kind: 'range', from: draft.from, to: draft.to };
      case 'recurring':
        return {
          kind: 'recurring',
          from: draft.recurringFrom,
          to: draft.recurringTo,
        };
      case 'month':
        return { kind: 'month', month: draft.month };
      case 'day':
        return { kind: 'day', day: draft.day };
      case 'folder':
      case 'album':
        return draft.collection
          ? {
              kind: draft.kind,
              collection: draft.collection.id,
              name: draft.collection.name.slice(0, 200),
            }
          : null;
      case 'tags':
        return {
          kind: 'tags',
          tags: draft.tags.map(({ id, name }) => ({ id, name })),
        };
      case 'favorites':
        return { kind: 'favorites' };
      case 'manual':
        return { kind: 'manual', q: draft.q.trim() };
    }
  })();
  const parsed = presentationSearchSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export type AnnualWindow = {
  fromDay: string;
  fromTime: string;
  toDay: string;
  toTime: string;
};

/** Splits a saved yearly window; the stored year is ignored by playback. */
export function annualWindow(config: Presentation): AnnualWindow {
  return {
    fromDay: config.start.slice(5, 10),
    fromTime: config.start.slice(11, 16),
    toDay: config.end.slice(5, 10),
    toTime: config.end.slice(11, 16),
  };
}

/**
 * Stores a yearly window with leap reference years so February 29 stays valid.
 * A window that ends before it starts crosses New Year and ends in a later year.
 */
export function composeAnnual(window: AnnualWindow) {
  if (!isMonthDay(window.fromDay) || !isMonthDay(window.toDay)) return null;
  const start = `${window.fromDay}T${window.fromTime}`;
  const end = `${window.toDay}T${window.toTime}`;
  if (start === end) return null;
  return {
    start: `2000-${start}`,
    end: `${end > start ? 2000 : 2004}-${end}`,
  };
}

const months = Array.from({ length: 12 }, (_, index) =>
  new Intl.DateTimeFormat('es', { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, index, 1)),
  ),
);
export const monthNames = months;

export function monthDayLabel(value: string) {
  const [month = 1, day = 1] = value.split('-').map(Number);
  return `${day} de ${months[month - 1] ?? ''}`;
}

function dateTimeLabel(value: string) {
  const date = new Date(`${value}:00Z`);
  return Number.isNaN(date.valueOf())
    ? value
    : new Intl.DateTimeFormat('es', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'UTC',
      }).format(date);
}

/** Plain-language schedule for summaries and the presentation list. */
export function describeSchedule(config: Presentation) {
  if (config.schedule === 'now') return 'Siempre, hasta que la desactives';
  if (config.schedule === 'once')
    return `Del ${dateTimeLabel(config.start)} al ${dateTimeLabel(config.end)}`;
  const window = annualWindow(config);
  return `Cada año, del ${monthDayLabel(window.fromDay)} (${window.fromTime}) al ${monthDayLabel(window.toDay)} (${window.toTime})`;
}

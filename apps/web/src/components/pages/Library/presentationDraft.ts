import { ApiError } from '@photos/api-client';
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

export type PresentationField =
  | 'search'
  | 'selection'
  | 'name'
  | 'priority'
  | 'description'
  | 'start'
  | 'end'
  | 'annual'
  | 'zone'
  | 'seconds'
  | 'transition'
  | 'confirm'
  | 'general';

export type PresentationIssue = {
  field: PresentationField;
  label: string;
  message: string;
  /** Wizard step that holds the field. */
  step: 0 | 1 | 2;
};

const presentationFields: Record<
  PresentationField,
  { label: string; step: 0 | 1 | 2; message?: string }
> = {
  search: {
    label: 'Fechas o criterio para buscar fotos',
    step: 0,
    message: 'Completa el criterio para buscar fotos.',
  },
  selection: {
    label: 'Fotos seleccionadas',
    step: 1,
    message: 'Quita las fotos repetidas; una presentación admite hasta 1000.',
  },
  name: {
    label: 'Nombre',
    step: 2,
    message: 'Escribe un nombre de 1 a 100 caracteres.',
  },
  priority: {
    label: 'Prioridad',
    step: 2,
    message: 'Indica una prioridad entera de 0 a 100.',
  },
  description: {
    label: 'Descripción',
    step: 2,
    message: 'Usa como máximo 400 caracteres.',
  },
  start: {
    label: 'Inicio de la reproducción',
    step: 2,
    message: 'Indica la fecha y la hora de inicio.',
  },
  end: {
    label: 'Fin de la reproducción',
    step: 2,
    message: 'Indica la fecha y la hora de fin.',
  },
  annual: {
    label: 'Fechas de reproducción de cada año',
    step: 2,
    message: 'Elige un día y una hora de inicio y de fin válidos.',
  },
  zone: {
    label: 'Zona horaria',
    step: 2,
    message: 'Indica una zona horaria válida, por ejemplo America/Bogota.',
  },
  seconds: {
    label: 'Segundos por foto',
    step: 2,
    message: 'Elige entre 2 y 120 segundos por foto.',
  },
  transition: {
    label: 'Transición',
    step: 2,
    message: 'Elige Fundido o Directa.',
  },
  confirm: {
    label: 'Confirmación familiar',
    step: 2,
    message: 'Confirma que las fotos serán visibles para toda la familia.',
  },
  general: { label: 'Datos de la presentación', step: 2 },
};

/** Issue for a wizard field with its label, step and default message. */
export function presentationIssue(
  field: PresentationField,
  message?: string,
): PresentationIssue {
  const info = presentationFields[field];
  return {
    field,
    label: info.label,
    step: info.step,
    message:
      message ??
      info.message ??
      'Recarga la página y vuelve a intentarlo; tu selección se conserva mientras no cierres el asistente.',
  };
}

function fieldOf(
  key: PropertyKey | undefined,
  schedule: Presentation['schedule'],
): PresentationField {
  if (key === 'approved') return 'selection';
  if ((key === 'start' || key === 'end') && schedule === 'annual')
    return 'annual';
  if (typeof key === 'string' && key !== 'general' && key in presentationFields)
    return key as PresentationField;
  return 'general';
}

type SchemaIssue = {
  path: readonly PropertyKey[];
  message: string;
  code?: string;
  keys?: readonly string[];
};

/**
 * One issue per field from schema issues, either local (Zod) or returned by
 * the server (`config.*` paths). Custom rules keep their own message.
 */
export function presentationIssues(
  issues: readonly SchemaIssue[],
  schedule: Presentation['schedule'],
): PresentationIssue[] {
  const found = new Map<PresentationField, PresentationIssue>();
  for (const issue of issues) {
    const path = issue.path[0] === 'config' ? issue.path.slice(1) : issue.path;
    const field = fieldOf(path[0], schedule);
    if (found.has(field)) continue;
    const message =
      issue.code === 'custom'
        ? issue.message
        : field === 'general'
          ? issue.code === 'unrecognized_keys'
            ? `La presentación incluye datos que no se guardan (${(issue.keys ?? []).join(', ')}). Recarga la página y vuelve a intentarlo.`
            : `El dato interno «${path.map(String).join('.') || 'configuración'}» no es válido. Recarga la página y vuelve a intentarlo.`
          : undefined;
    found.set(field, presentationIssue(field, message));
  }
  return [...found.values()].sort((a, b) => a.step - b.step);
}

export type SaveFailure = {
  kind: 'validation' | 'permission' | 'connection' | 'selection' | 'internal';
  message: string;
  issues: PresentationIssue[];
};

/** Explains a failed save so the person knows what happened and what to do. */
export function saveFailure(
  failure: unknown,
  schedule: Presentation['schedule'],
): SaveFailure {
  if (!(failure instanceof ApiError))
    return {
      kind: 'connection',
      message:
        'Se perdió la conexión al guardar. Tus datos siguen aquí; vuelve a intentarlo.',
      issues: [],
    };
  if (failure.code === 'NETWORK_ERROR' || failure.status === 408)
    return {
      kind: 'connection',
      message: `${failure.message} Tus datos siguen aquí; guardar de nuevo no crea otra presentación.`,
      issues: [],
    };
  if (failure.status === 401 || failure.status === 403)
    return {
      kind: 'permission',
      message:
        failure.status === 401
          ? 'Tu sesión ha caducado. Inicia sesión de nuevo en otra pestaña y vuelve a guardar.'
          : 'Tu cuenta no puede gestionar presentaciones. Pide a un administrador de la familia que la guarde.',
      issues: [],
    };
  if (failure.code === 'INVALID_SELECTION')
    return {
      kind: 'selection',
      message:
        'Algunas fotos ya no están disponibles o no son fotos publicadas. Revisa la selección y usa «Aplicar orden» para quitar las que faltan.',
      issues: [
        presentationIssue(
          'selection',
          'Hay fotos que ya no están disponibles para la familia.',
        ),
      ],
    };
  if (failure.code === 'APPROVAL_REQUIRED')
    return {
      kind: 'validation',
      message: failure.message,
      issues: [presentationIssue('confirm')],
    };
  if (failure.status === 400 || failure.status === 422) {
    const issues = presentationIssues(failure.issues ?? [], schedule);
    return {
      kind: 'validation',
      message: issues.length
        ? 'El servidor rechazó algunos campos.'
        : failure.message,
      issues,
    };
  }
  return {
    kind: 'internal',
    message: `No se pudo guardar por un error del servidor${failure.requestId ? ` (referencia ${failure.requestId})` : ''}. Tus datos siguen aquí; vuelve a intentarlo en unos minutos.`,
    issues: [],
  };
}

/** Yearly playback window suggested from a yearly search, not applied. */
export function suggestedAnnual(search: PresentationSearch | null) {
  if (!search) return null;
  const monthEnd = (month: number) =>
    `${String(month).padStart(2, '0')}-${[31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]}`;
  const window =
    search.kind === 'recurring'
      ? { fromDay: search.from, toDay: search.to }
      : search.kind === 'day'
        ? { fromDay: search.day, toDay: search.day }
        : search.kind === 'month'
          ? {
              fromDay: `${String(search.month).padStart(2, '0')}-01`,
              toDay: monthEnd(search.month),
            }
          : null;
  return window ? { ...window, fromTime: '00:00', toTime: '23:59' } : null;
}

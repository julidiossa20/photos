import { z } from 'zod';

// Upper bound of approved photos; it also caps "select every match".
export const presentationPhotoLimit = 1000;

const monthDayPattern = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const monthLengths = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Checks a month and day written as MM-DD. February 29 is valid. */
export function isMonthDay(value: string) {
  if (!monthDayPattern.test(value)) return false;
  const [month = 0, day = 0] = value.split('-').map(Number);
  return day <= (monthLengths[month - 1] ?? 0);
}
export const monthDaySchema = z.string().refine(isMonthDay);

/** Inclusive yearly range. A range whose start follows its end crosses New Year. */
export function inRecurringRange(monthDay: string, from: string, to: string) {
  return from <= to
    ? monthDay >= from && monthDay <= to
    : monthDay >= from || monthDay <= to;
}

const isLeapYear = (year: number) =>
  year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

/**
 * Concrete dates of a yearly range starting in the given year. February 29
 * moves to March 1 as a start and to February 28 as an end in common years,
 * matching the dates that `inRecurringRange` accepts. Returns null when the
 * range has no day in that year.
 */
export function recurringOccurrence(from: string, to: string, year: number) {
  const date = (monthDay: string, target: number, edge: 'start' | 'end') => {
    const value =
      monthDay === '02-29' && !isLeapYear(target)
        ? edge === 'start'
          ? '03-01'
          : '02-28'
        : monthDay;
    return `${String(target).padStart(4, '0')}-${value}`;
  };
  const start = date(from, year, 'start');
  const end = date(to, from <= to ? year : year + 1, 'end');
  return start <= end ? { start, end } : null;
}

const collectionName = z.string().trim().max(200).optional();
export const presentationSearchSchema = z
  .discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('range'),
      from: z.iso.date(),
      to: z.iso.date(),
    }),
    z.strictObject({
      kind: z.literal('recurring'),
      from: monthDaySchema,
      to: monthDaySchema,
    }),
    z.strictObject({
      kind: z.literal('month'),
      month: z.number().int().min(1).max(12),
    }),
    z.strictObject({ kind: z.literal('day'), day: monthDaySchema }),
    z.strictObject({
      kind: z.literal('folder'),
      collection: z.uuid(),
      name: collectionName,
    }),
    z.strictObject({
      kind: z.literal('album'),
      collection: z.uuid(),
      name: collectionName,
    }),
    z.strictObject({
      kind: z.literal('tags'),
      tags: z
        .array(
          z.strictObject({
            id: z.uuid(),
            name: z.string().trim().min(1).max(120),
          }),
        )
        .min(1)
        .max(20),
    }),
    z.strictObject({ kind: z.literal('favorites') }),
    z.strictObject({
      kind: z.literal('manual'),
      q: z.string().trim().max(120),
    }),
  ])
  .refine((search) => search.kind !== 'range' || search.from <= search.to, {
    path: ['to'],
    message: 'La fecha final debe ser igual o posterior a la inicial.',
  });
export type PresentationSearch = z.infer<typeof presentationSearchSchema>;

const months = Array.from({ length: 12 }, (_, index) =>
  new Intl.DateTimeFormat('es', { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, index, 1)),
  ),
);
const monthDayLabel = (value: string) => {
  const [month = 1, day = 1] = value.split('-').map(Number);
  return `${day} de ${months[month - 1]}`;
};
const dateLabel = (value: string) =>
  new Intl.DateTimeFormat('es', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${value}T00:00:00Z`),
  );

/** Short Spanish description of a search, used in summaries and lists. */
export function describePresentationSearch(search: PresentationSearch) {
  switch (search.kind) {
    case 'range':
      return `Del ${dateLabel(search.from)} al ${dateLabel(search.to)}`;
    case 'recurring':
      return `Cada año, del ${monthDayLabel(search.from)} al ${monthDayLabel(search.to)}`;
    case 'month':
      return `Todo ${months[search.month - 1]}, de cualquier año`;
    case 'day':
      return `Cada ${monthDayLabel(search.day)}, de cualquier año`;
    case 'folder':
      return `Carpeta ${search.name || 'seleccionada'}`;
    case 'album':
      return `Álbum ${search.name || 'seleccionado'}`;
    case 'tags':
      return `Etiquetas: ${search.tags.map((tag) => tag.name).join(', ')}`;
    case 'favorites':
      return 'Favoritas';
    case 'manual':
      return search.q
        ? `Selección manual entre «${search.q}»`
        : 'Selección manual';
  }
}

const presentationOrderSchema = z.enum(['recent', 'oldest', 'random']);
const seedSchema = z
  .string()
  .regex(/^[\w-]{0,64}$/)
  .default('');
export const presentationMatchQuerySchema = z.strictObject({
  search: presentationSearchSchema,
  order: presentationOrderSchema,
  seed: seedSchema,
  offset: z.number().int().min(0).max(1_000_000).default(0),
  limit: z.number().int().min(1).max(96).default(48),
});
export type PresentationMatchQuery = z.input<
  typeof presentationMatchQuerySchema
>;
export type PresentationMatch = {
  id: string;
  taken: string | null;
  name: string;
};
export type PresentationMatchPage = {
  items: PresentationMatch[];
  total: number;
};
export const presentationAllMatchesSchema = presentationMatchQuerySchema.omit({
  offset: true,
  limit: true,
});
export type PresentationAllMatches = {
  ids: string[];
  total: number;
  truncated: boolean;
};
export const presentationSortSchema = z.strictObject({
  ids: z.array(z.uuid()).max(presentationPhotoLimit),
  order: presentationOrderSchema,
  seed: seedSchema,
});

export const presentationSchema = z
  .strictObject({
    id: z.uuid(),
    normal: z.boolean(),
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(400),
    enabled: z.boolean(),
    schedule: z.enum(['now', 'once', 'annual']),
    start: z.iso
      .datetime({ local: true })
      .refine((value) => value.length === 16, {
        message: 'Indica la fecha y la hora sin segundos.',
      }),
    end: z.iso
      .datetime({ local: true })
      .refine((value) => value.length === 16, {
        message: 'Indica la fecha y la hora sin segundos.',
      }),
    zone: z
      .string()
      .max(80)
      .refine((zone) => {
        try {
          new Intl.DateTimeFormat('es', { timeZone: zone });
          return true;
        } catch {
          return false;
        }
      }, 'Indica una zona horaria válida, por ejemplo America/Bogota.'),
    priority: z.number().int().min(0).max(100),
    autoplay: z.boolean().optional(),
    seconds: z.number().int().min(2).max(120),
    transition: z.enum(['fade', 'none']),
    count: z.number().int().min(1).max(100),
    order: presentationOrderSchema,
    criterion: z.enum([
      'all',
      'month',
      'anniversary',
      'today',
      'years',
      'year',
      'range',
      'album',
      'folder',
      'favorites',
      'random',
    ]),
    year: z.number().int().min(1).max(9999),
    from: z.iso.date(),
    to: z.iso.date(),
    collection: z.uuid().nullable(),
    approved: z
      .array(z.uuid())
      .max(presentationPhotoLimit)
      .refine((ids) => new Set(ids).size === ids.length),
    // Search used by the guided assistant; older presentations do not have it.
    search: presentationSearchSchema.optional(),
  })
  .refine((p) => p.normal || !p.enabled || p.approved.length > 0, {
    path: ['approved'],
    message: 'Añade al menos una foto antes de activar la presentación.',
  })
  .refine((p) => p.normal || p.schedule === 'now' || p.start < p.end, {
    path: ['end'],
    message: 'El fin de la reproducción debe ser posterior al inicio.',
  })
  .refine(
    (p) =>
      p.normal ||
      p.schedule !== 'annual' ||
      p.start.slice(5) !== p.end.slice(5),
    {
      path: ['end'],
      message: 'El inicio y el fin de cada año no pueden coincidir.',
    },
  )
  .refine((p) => p.criterion !== 'range' || p.from <= p.to, {
    path: ['to'],
    message: 'La fecha final debe ser igual o posterior a la inicial.',
  })
  .refine(
    (p) => !['folder', 'album'].includes(p.criterion) || p.collection !== null,
    { path: ['collection'], message: 'Selecciona un álbum o una carpeta.' },
  )
  .refine((p) => !p.normal || !p.approved.length, {
    path: ['approved'],
    message: 'La presentación de días normales no guarda fotos elegidas.',
  });
export type Presentation = z.infer<typeof presentationSchema>;
/** Saved presentation as listed by the server, with its computed state. */
export type PresentationEntry = Presentation & { state?: string };

/** Keeps only the fields accepted by `presentationSchema` (drops `state`). */
export function presentationConfig(entry: PresentationEntry): Presentation {
  const { state: _state, ...config } = entry;
  return config;
}
export type Playback = {
  ids: string[];
  captures?: Record<string, string>;
  name?: string;
  autoplay?: boolean | undefined;
  seconds?: number;
  special?: string;
  transition?: Presentation['transition'];
  expires?: number;
};

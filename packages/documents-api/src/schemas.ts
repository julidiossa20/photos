import { annexKinds, type DocumentAnnexKind } from '@photos/shared';
import { z } from 'zod';

export const uuid = z.uuid();
export const offset = z.coerce.number().int().min(0).max(1_000_000).default(0);
export const name = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine(
    (value) => !/[\\/\p{Cc}]/u.test(value) && value !== '.' && value !== '..',
  );
export const folderName = name.pipe(z.string().max(120));
/** Free text shown to people, so dates such as `1/1/2027` are valid. */
export const batchLabel = z
  .string()
  .trim()
  .max(255)
  .refine((value) => !/\p{Cc}/u.test(value));
export const description = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => !value.includes('\0'));
export const sourcePath = z
  .string()
  .max(1024)
  .refine((value) => {
    const segments = value.split('/');
    return (
      segments.length <= 12 &&
      segments.every((segment) => name.safeParse(segment).success)
    );
  });
export const organization = z.enum(['pending', 'skipped', 'organized']);
export const annexKind = z.enum(
  Object.keys(annexKinds) as [DocumentAnnexKind, ...DocumentAnnexKind[]],
);
export const annexLabel = z
  .string()
  .trim()
  .max(120)
  .refine((value) => !/\p{Cc}/u.test(value));
/** Lower-case name without extension nor copy/version suffixes, used to suggest possible versions. */
export const nameStem = (column: string) =>
  String.raw`regexp_replace(lower(regexp_replace(${column},'\.[^.]*$','')),'([ _.-]*(\(\d+\)|copia|copy|final|v\d+|versi(o|ó)n ?\d*))+$','','g')`;
export const filters = z.strictObject({
  q: z.string().trim().max(120).optional(),
  folder: uuid.optional(),
  view: z
    .enum([
      'library',
      'recent',
      'favorites',
      'archive',
      'trash',
      'contributions',
      'review',
      'removals',
      'expiring',
      'organize',
    ])
    .default('library'),
  order: z.enum(['recent', 'name', 'size', 'date', 'type']).default('recent'),
  criterion: z.enum(['document', 'added', 'expiry']).default('document'),
  timeZone: z
    .string()
    .max(64)
    .regex(/^[A-Za-z0-9_+\-/]+$/)
    .default('UTC'),
  /** `YYYY`, `YYYY-MM` or `none` (documents without the selected date). */
  period: z
    .string()
    .regex(/^(?:\d{4}(?:-(?:0[1-9]|1[0-2]))?|none)$/)
    .optional(),
  /** Chronological jump: start at this month (`YYYY-MM`) or at the undated group. */
  from: z
    .string()
    .regex(/^(?:\d{4}-(?:0[1-9]|1[0-2])|none)$/)
    .optional(),
  cursor: z.string().max(300).optional(),
  subfolders: z.enum(['1']).optional(),
  organization: organization.optional(),
  expiry: z.enum(['expired', 'soon', 'any']).optional(),
  favorite: z.enum(['1']).optional(),
  queue: z
    .enum([
      'pending',
      'unclassified',
      'duplicates',
      'undated',
      'untagged',
      'organized',
      'skipped',
    ])
    .default('pending'),
  batch: uuid.optional(),
  format: z.string().max(100).optional(),
  tag: z.string().max(80).optional(),
  dateFrom: z.iso.date().optional(),
  dateTo: z.iso.date().optional(),
  addedFrom: z.iso.date().optional(),
  addedTo: z.iso.date().optional(),
  minSize: z.coerce.number().int().min(0).optional(),
  maxSize: z.coerce.number().int().min(0).optional(),
  offset,
});
export const tag = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((value) => !value.includes('\0'));
export const patch = z.strictObject({
  name: name.optional(),
  description: description.optional(),
  documentDate: z.iso.date().nullable().optional(),
  expiresOn: z.iso.date().nullable().optional(),
  tags: z.array(tag).max(30).optional(),
  /** Adds tags while keeping the existing ones, for batch labelling. */
  addTags: z.array(tag).min(1).max(30).optional(),
  folderId: uuid.optional(),
  organization: organization.optional(),
  favorite: z.boolean().optional(),
  action: z
    .enum([
      'archive',
      'unarchive',
      'trash',
      'restore',
      'approve',
      'reject',
      'retry',
      'request-removal',
      'reject-removal',
      'approve-removal',
    ])
    .optional(),
});

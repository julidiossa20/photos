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
    ])
    .default('library'),
  order: z.enum(['recent', 'name', 'size']).default('recent'),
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
export const patch = z.strictObject({
  name: name.optional(),
  description: description.optional(),
  documentDate: z.iso.date().nullable().optional(),
  expiresOn: z.iso.date().nullable().optional(),
  tags: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(80)
        .refine((value) => !value.includes('\0')),
    )
    .max(30)
    .optional(),
  folderId: uuid.optional(),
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

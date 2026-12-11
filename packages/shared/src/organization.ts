import { z } from 'zod';

export const collectionName = z
  .string()
  .refine((value) => !/\p{Cc}/u.test(value))
  .transform((value) => value.normalize('NFC').trim())
  .pipe(z.string().min(1).max(120));

export const folderInputSchema = z.strictObject({
  name: collectionName,
  description: z.string().trim().max(2048).nullable().optional(),
  folderId: z.uuid().nullable().optional(),
  permissions: z
    .array(
      z.strictObject({ id: z.uuid(), level: z.enum(['view', 'organize']) }),
    )
    .max(500)
    .optional(),
});
export const folderUpdateSchema = folderInputSchema
  .omit({ folderId: true, permissions: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0);

export const organizationSorts = [
  'name',
  'name-desc',
  'created',
  'updated',
] as const;
export const organizationQuerySchema = z.strictObject({
  folderId: z.uuid().optional(),
  q: z.string().trim().max(120).optional(),
  sort: z.enum(organizationSorts).default('name'),
  kind: z.enum(['folder', 'album']).optional(),
  parentOnly: z.enum(['1']).optional(),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});
export const organizationMoveSchema = z
  .strictObject({
    folderId: z.uuid().nullable(),
    items: z
      .array(
        z.strictObject({ kind: z.enum(['folder', 'album']), id: z.uuid() }),
      )
      .min(1)
      .max(100),
  })
  .refine(
    ({ items }) =>
      new Set(items.map(({ kind, id }) => `${kind}:${id}`)).size ===
      items.length,
  );

export const addToAlbumsSchema = z.strictObject({
  albumIds: z
    .array(z.uuid())
    .min(1)
    .max(20)
    .transform((ids) => [...new Set(ids)]),
  mediaIds: z
    .array(z.uuid())
    .min(1)
    .max(100)
    .transform((ids) => [...new Set(ids)]),
});

export type FolderInput = z.infer<typeof folderInputSchema>;
export type FolderUpdate = z.infer<typeof folderUpdateSchema>;
export type OrganizationMove = z.infer<typeof organizationMoveSchema>;
export type OrganizationQuery = z.input<typeof organizationQuerySchema>;
export type OrganizationSort = (typeof organizationSorts)[number];
export type FolderReference = { id: string; name: string };
export type OrganizationEntry = {
  id: string;
  kind: 'folder' | 'album';
  name: string;
  description: string | null;
  folderId: string | null;
  createdAt: string;
  updatedAt: string;
  coverId: string | null;
  customCoverId: string | null;
  count: number;
  folderCount: number;
  albumCount: number;
  smart?: boolean;
  canOrganize?: boolean;
  path: FolderReference[];
};
export type OrganizationPage = {
  breadcrumbs: FolderReference[];
  canOrganize?: boolean;
  items: OrganizationEntry[];
  nextOffset: number | null;
};

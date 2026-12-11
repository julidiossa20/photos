import { z } from 'zod';
import { type MediaSearch, mediaSearchSchema } from './media-catalog.js';
import { collectionName } from './organization.js';

const smartAlbumRules = mediaSearchSchema.refine((rules) =>
  Object.values(rules).some((value) => value !== undefined),
);
export const albumInputSchema = z.strictObject({
  name: collectionName,
  description: z.string().trim().max(2048).nullable().optional(),
  folderId: z.uuid().nullable().optional(),
  rules: smartAlbumRules.optional(),
});
export const albumUpdateSchema = albumInputSchema
  .partial()
  .extend({ coverId: z.uuid().nullable().optional() })
  .refine((value) => Object.keys(value).length > 0);
export type AlbumInput = z.infer<typeof albumInputSchema>;
export type AlbumUpdate = z.infer<typeof albumUpdateSchema>;
export type Album = {
  id: string;
  name: string;
  description: string | null;
  coverId: string | null;
  count: number;
  folderId?: string | null;
  customCoverId?: string | null;
  rules?: MediaSearch | null;
  canOrganize?: boolean;
};
export type AlbumOrigin = { jobId: string; folder: string; count: number };

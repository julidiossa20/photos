import { z } from 'zod';
import { collectionName } from './organization.js';

export const albumInputSchema = z.strictObject({
  name: collectionName,
  description: z.string().trim().max(2048).nullable().optional(),
  folderId: z.uuid().nullable().optional(),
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
};
export type AlbumOrigin = { jobId: string; folder: string; count: number };

import { z } from 'zod';

export const albumInputSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2048).nullable().optional(),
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
};
export type AlbumOrigin = { jobId: string; folder: string; count: number };

import { z } from 'zod';
import type { MediaMime } from './media-metadata.js';

export type MediaItem = {
  id: string;
  kind: 'photo' | 'video';
  mime: MediaMime;
  size: number;
  title: string | null;
  originalName: string;
  capturedAt: string | null;
  localTime: string | null;
  width: number | null;
  height: number | null;
  archived: boolean | null;
  description: string | null;
  durationSeconds: number | null;
  processingStatus: 'pending' | 'running' | 'ready' | 'failed';
  camera: { make: string | null; model: string | null } | null;
  captureSource: string | null;
  hasLocation: boolean;
  favorite: boolean;
  trashedAt: string | null;
  modifiedAt: string | null;
  conflicts: ('capturedAt' | 'location' | 'description')[];
};
export type MediaLocation = {
  latitude: number;
  longitude: number;
  altitude: number | null;
};

const mediaMonth = z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/);
export const mediaPeriodSchema = z.union([mediaMonth, z.literal('unknown')]);
export const mediaTimelineScopeSchema = z.union([
  mediaPeriodSchema,
  z.literal('all'),
]);
export type MediaPeriod = z.infer<typeof mediaPeriodSchema>;
export type MediaTimelineScope = z.infer<typeof mediaTimelineScopeSchema>;
export const mediaTimelineSchema = z.object({
  months: z.array(
    z.object({
      period: mediaMonth,
      count: z.number().int().positive(),
      coverId: z.uuid().nullable(),
    }),
  ),
  undated: z.number().int().nonnegative(),
});
export type MediaTimeline = z.infer<typeof mediaTimelineSchema>;
export const mediaTimelineTimeSchema = z.union([
  z.literal(''),
  z.iso.datetime({ local: true }),
]);
export type MediaCursor = {
  sortAt: string;
  id: string;
  period?: MediaPeriod;
  captureTime?: string;
};
export type MediaPage = { items: MediaItem[]; nextCursor: MediaCursor | null };
export type MediaDerivative = 'thumbnail' | 'preview';
export const mediaViews = ['library', 'favorites', 'archive', 'trash'] as const;
export type MediaView = (typeof mediaViews)[number];
export const mediaSearchFields = {
  q: z.string().trim().min(1).max(120).optional(),
  kind: z.enum(['photo', 'video']).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  camera: z.string().trim().min(1).max(80).optional(),
  device: z.enum(['ANDROID_PHONE', 'IOS_PHONE']).optional(),
  location: z.enum(['yes', 'no']).optional(),
};
export const mediaSearchSchema = z
  .strictObject(mediaSearchFields)
  .refine(({ from, to }) => !from || !to || from <= to);
export type MediaSearch = z.infer<typeof mediaSearchSchema>;
export type MediaManagement = {
  originals: number;
  bytes: number;
  jobs: {
    id: string;
    status: 'running' | 'cancelled' | 'finished' | 'failed' | 'interrupted';
    updatedAt: string;
    total: number;
    completed: number;
  }[];
};
export const mediaUpdateSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(255).nullable().optional(),
    description: z.string().trim().min(1).max(2048).nullable().optional(),
    capturedAt: z.iso.datetime().nullable().optional(),
    location: z
      .strictObject({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        altitude: z.number().nullable(),
      })
      .nullable()
      .optional(),
    archived: z.boolean().optional(),
    favorite: z.boolean().optional(),
    trashed: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export type MediaUpdate = z.infer<typeof mediaUpdateSchema>;

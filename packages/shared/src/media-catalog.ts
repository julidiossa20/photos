import { z } from 'zod';
import type { MediaMime } from './media-metadata.js';
import {
  captureDaySchema,
  captureMonthSchema,
  captureYearSchema,
  metadataFields,
  metadataRevisionSchema,
  type PartialCapture,
} from './media-organization.js';
import {
  type MediaReview,
  organizationNeeds,
  reviewStates,
} from './media-review.js';

export type MediaItem = {
  revision: number;
  review?: MediaReview;
  id: string;
  kind: 'photo' | 'video';
  mime: MediaMime;
  size: number;
  title: string | null;
  originalName: string;
  capturedAt: string | null;
  localTime: string | null;
  partialCapture?: PartialCapture;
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

export const mediaPeriodSchema = z.union([
  captureMonthSchema,
  captureYearSchema,
  z.literal('unknown'),
]);
export const mediaTimelineScopeSchema = z.union([
  mediaPeriodSchema,
  z.literal('all'),
]);
export type MediaPeriod = z.infer<typeof mediaPeriodSchema>;
export type MediaTimelineScope = z.infer<typeof mediaTimelineScopeSchema>;
export const mediaTimelineSchema = z.object({
  months: z.array(
    z.object({
      period: captureMonthSchema,
      count: z.number().int().positive(),
      coverId: z.uuid().nullable(),
    }),
  ),
  yearOnly: z
    .array(
      z.object({
        period: captureYearSchema,
        count: z.number().int().positive(),
        coverId: z.uuid().nullable(),
      }),
    )
    .optional(),
  undated: z.number().int().nonnegative(),
});
export type MediaTimeline = z.infer<typeof mediaTimelineSchema>;
export const mediaTimelineTimeSchema = z.union([
  z.literal(''),
  z.iso.datetime({ local: true }),
  captureYearSchema,
  captureMonthSchema,
  captureDaySchema,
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
  from: captureDaySchema.optional(),
  to: captureDaySchema.optional(),
  camera: z.string().trim().min(1).max(80).optional(),
  device: z.enum(['ANDROID_PHONE', 'IOS_PHONE']).optional(),
  location: z.enum(['yes', 'no']).optional(),
  tag: z.uuid().optional(),
  review: z.enum(reviewStates).optional(),
  need: z.enum(organizationNeeds).optional(),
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
    ...metadataFields,
    revision: metadataRevisionSchema.optional(),
    capturedAt: z.iso.datetime().nullable().optional(),
    archived: z.boolean().optional(),
    favorite: z.boolean().optional(),
    trashed: z.boolean().optional(),
  })
  .refine(
    (value) =>
      Object.keys(value).some((key) => key !== 'revision') &&
      (value.captureDate === undefined || value.capturedAt === undefined),
  );
export type MediaUpdate = z.infer<typeof mediaUpdateSchema>;

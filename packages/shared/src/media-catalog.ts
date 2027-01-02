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
import { mediaAreaSchema } from './places.js';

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
  captureOffsetMinutes?: number | null;
  orientation?: number | null;
  technical?: {
    iso: number | null;
    exposureSeconds: number | null;
    aperture: number | null;
    codec: string | null;
  };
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
export type MediaDerivative = 'thumbnail' | 'preview' | 'video';
export const mediaViews = ['library', 'favorites', 'archive', 'trash'] as const;
export type MediaView = (typeof mediaViews)[number];
export const mediaOrigins = ['upload', 'takeout', 'loose'] as const;
export const mediaFormats = ['image/jpeg', 'image/png', 'video/mp4'] as const;
const searchNumber = z.union([
  z.number(),
  z
    .string()
    .regex(/^\d+(?:\.\d+)?$/)
    .transform(Number),
]);
const pixels = searchNumber.pipe(z.number().int().min(1).max(100_000));
const seconds = searchNumber.pipe(z.number().min(0).max(2_678_400));
export const mediaSearchFields = {
  q: z.string().trim().min(1).max(120).optional(),
  kind: z.enum(['photo', 'video']).optional(),
  from: captureDaySchema.optional(),
  to: captureDaySchema.optional(),
  camera: z.string().trim().min(1).max(80).optional(),
  device: z.enum(['ANDROID_PHONE', 'IOS_PHONE']).optional(),
  location: z.enum(['yes', 'no']).optional(),
  area: mediaAreaSchema.optional(),
  geoFolder: z.uuid().optional(),
  tag: z.uuid().optional(),
  inAlbum: z.uuid().optional(),
  origin: z.enum(mediaOrigins).optional(),
  format: z.enum(mediaFormats).optional(),
  minWidth: pixels.optional(),
  minHeight: pixels.optional(),
  minDuration: seconds.optional(),
  maxDuration: seconds.optional(),
  review: z.enum(reviewStates).optional(),
  need: z.enum(organizationNeeds).optional(),
};
export const mediaSearchSchema = z
  .strictObject(mediaSearchFields)
  .refine(validMediaSearchBounds);
export type MediaSearch = z.infer<typeof mediaSearchSchema>;
export function validMediaSearchBounds({
  from,
  to,
  minDuration,
  maxDuration,
}: {
  from?: string;
  to?: string;
  minDuration?: number;
  maxDuration?: number;
}) {
  return (
    (!from || !to || from <= to) &&
    (minDuration === undefined ||
      maxDuration === undefined ||
      minDuration <= maxDuration)
  );
}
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
export type StorageOverview = {
  photographs: { count: number; bytes: number };
  videos: { count: number; bytes: number };
  documents?: { count: number; bytes: number };
  inventory?: {
    registered: { count: number; bytes: number };
    photos: { count: number; bytes: number };
    shared: { count: number; bytes: number };
    documentPreviews: { count: number; bytes: number } | null;
    recipeImages: { count: number; bytes: number };
  };
  derivatives: { count: number; bytes: number } | null;
  trash: { count: number; bytes: number };
  unlinked: { count: number; bytes: number };
  largest: { id: string; name: string; bytes: number; trashed: boolean }[];
};
export type FileIntegrity =
  | 'ok'
  | 'missing'
  | 'size-mismatch'
  | 'hash-mismatch';
export const processingFailures = [
  'unsupported',
  'corrupt',
  'timeout',
  'space',
  'permission',
  'storage',
  'playback',
  'unknown',
] as const;
export type ProcessingFailure = (typeof processingFailures)[number];
export type MediaMaintenance = {
  ready: number;
  pending: number;
  running: number;
  failed: number;
  withoutPlayback: number;
  failures: { id: string; name: string; error: ProcessingFailure | null }[];
};
export type DerivativeScan = {
  checked: number;
  requeued: number;
  next: string | null;
};
export const mediaRetrySchema = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(100).optional(),
});
export const derivativeScanSchema = z.strictObject({
  after: z.uuid().optional(),
});
export const mediaUpdateSchema = z
  .strictObject({
    ...metadataFields,
    revision: metadataRevisionSchema.optional(),
    // An explicit offset keeps the local wall time and zone typed by the user.
    capturedAt: z.iso
      .datetime({ offset: true })
      .refine((value) => {
        const offset = /([+-])(\d{2}):?(\d{2})$/.exec(value);
        return !offset || Number(offset[2]) * 60 + Number(offset[3]) <= 840;
      })
      .nullable()
      .optional(),
    restoreLocation: z.literal(true).optional(),
    archived: z.boolean().optional(),
    favorite: z.boolean().optional(),
    trashed: z.boolean().optional(),
  })
  .refine(
    (value) =>
      Object.keys(value).some((key) => key !== 'revision') &&
      (value.captureDate === undefined || value.capturedAt === undefined) &&
      !(value.restoreLocation && value.location !== undefined),
  );
export type MediaUpdate = z.infer<typeof mediaUpdateSchema>;

import { z } from 'zod';
import { partialCaptureSchema } from './media-organization.js';

const nullableText = z.string().nullable();
const nullableNumber = z.number().nullable();
const dimension = z.number().int().positive().nullable();
const source = z.enum([
  'user',
  'takeout.photoTakenTime',
  'takeout.geoData',
  'takeout.geoDataExif',
  'takeout.description',
  'exif',
  'iptc',
  'xmp',
  'quicktime',
]);

const capture = z.strictObject({
  instant: z.iso.datetime().nullable(),
  localTime: z.iso.datetime({ local: true }).nullable(),
  offsetMinutes: z.number().int().min(-840).max(840).nullable(),
  source,
});
const location = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  altitude: nullableNumber,
  source,
});
const description = z.strictObject({ text: z.string().min(1), source });

export const mediaMetadataSchema = z.strictObject({
  schemaVersion: z.literal(1),
  kind: z.enum(['photo', 'video']),
  id: z.uuid().nullable(),
  originalName: z.string().min(1),
  mime: z.enum(['image/jpeg', 'image/png', 'video/mp4']),
  size: z.number().int().nonnegative(),
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .nullable(),
  title: nullableText,
  archived: z.boolean().nullable(),
  description: description.nullable(),
  capturedAt: capture.nullable(),
  partialCapture: partialCaptureSchema.optional(),
  sourceCreatedAt: z.iso.datetime().nullable(),
  deviceType: z.enum(['ANDROID_PHONE', 'IOS_PHONE']).nullable().optional(),
  importedAt: z.iso.datetime().nullable(),
  modifiedAt: z.iso.datetime().nullable(),
  location: location.nullable(),
  width: dimension,
  height: dimension,
  orientation: z.number().int().min(1).max(8).nullable(),
  camera: z
    .strictObject({
      make: nullableText,
      model: nullableText,
      lens: nullableText,
      iso: nullableNumber,
      aperture: nullableNumber,
      exposureSeconds: nullableNumber,
      focalLengthMm: nullableNumber,
    })
    .nullable(),
  video: z
    .strictObject({
      durationSeconds: z.number().nonnegative().nullable(),
      codec: nullableText,
      framesPerSecond: z.number().positive().nullable(),
      rotationDegrees: nullableNumber,
      audio: z.array(
        z.strictObject({
          codec: nullableText,
          sampleRateHz: dimension,
          channels: dimension,
        }),
      ),
    })
    .nullable(),
  candidates: z.strictObject({
    capturedAt: z.array(capture),
    location: z.array(location),
    description: z.array(description),
  }),
  conflicts: z.array(z.enum(['capturedAt', 'location', 'description'])),
});

export type MediaMetadata = z.infer<typeof mediaMetadataSchema>;
export type MediaMime = MediaMetadata['mime'];

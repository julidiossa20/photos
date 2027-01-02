import { z } from 'zod';

const sha256 = z
  .string()
  .regex(/^[0-9a-fA-F]{64}$/)
  .transform((value) => value.toLowerCase());

export const androidReleaseFieldsSchema = z.strictObject({
  versionName: z
    .string()
    .trim()
    .regex(/^[0-9A-Za-z][0-9A-Za-z._+-]{0,39}$/),
  versionCode: z.coerce.number().int().positive().max(2_100_000_000),
  minSupportedVersionCode: z.coerce.number().int().positive(),
  minAndroidSdk: z.coerce.number().int().min(21).max(100),
  releaseNotes: z.array(z.string().trim().min(1).max(500)).max(50).default([]),
  gitRevision: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{7,64}$/)
    .optional(),
  signerSha256: sha256.optional(),
  sha256: sha256.optional(),
  sizeBytes: z.coerce.number().int().positive().optional(),
});
export type AndroidReleaseFields = z.input<typeof androidReleaseFieldsSchema>;

export const androidReleaseManifestSchema = z.strictObject({
  versionName: z.string().min(1).max(40),
  versionCode: z.number().int().positive(),
  minSupportedVersionCode: z.number().int().positive(),
  publishedAt: z.iso.datetime({ offset: true }),
  sizeBytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  downloadUrl: z.string().startsWith('/'),
  releaseNotes: z.array(z.string()),
  minAndroidSdk: z.number().int().positive(),
  gitRevision: z.string().optional(),
  signerSha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});
export type AndroidReleaseManifest = z.infer<
  typeof androidReleaseManifestSchema
>;

export const androidReleaseDownloadPath = '/api/v1/android/release/apk';

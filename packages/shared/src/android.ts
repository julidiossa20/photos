import { z } from 'zod';

const sha256 = z
  .string()
  .regex(/^[0-9a-fA-F]{64}$/)
  .transform((value) => value.toLowerCase());

/** Java package name used as Android applicationId. */
export const androidApplicationIdSchema = z
  .string()
  .trim()
  .max(255)
  .regex(/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/);

export const androidReleaseFieldsSchema = z.strictObject({
  applicationId: androidApplicationIdSchema.optional(),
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

/**
 * Server-side checks passed when the APK was published. Releases published
 * before validation existed have no `validation`.
 */
export const androidReleaseValidationSchema = z.strictObject({
  verifiedAt: z.iso.datetime({ offset: true }),
  schemes: z.array(z.enum(['v1', 'v2', 'v3'])),
  /** How the signer was trusted: allow-list, same as the previous release or first publish. */
  signerTrust: z.enum(['allow-list', 'identity', 'previous', 'first']),
  targetSdkVersion: z.number().int().positive().optional(),
  /** Who published it: manual upload, command line or the build machine. */
  source: z.enum(['manual', 'cli', 'builder']).optional(),
});
export type AndroidReleaseValidation = z.infer<
  typeof androidReleaseValidationSchema
>;

export const androidReleaseManifestSchema = z.strictObject({
  applicationId: z.string().min(1).max(255).optional(),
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
  validation: androidReleaseValidationSchema.optional(),
});
export type AndroidReleaseManifest = z.infer<
  typeof androidReleaseManifestSchema
>;

/** Current and previous releases kept by the server (administration). */
export const androidReleaseListSchema = z.strictObject({
  current: androidReleaseManifestSchema.optional(),
  previous: androidReleaseManifestSchema.optional(),
});
export type AndroidReleaseList = z.infer<typeof androidReleaseListSchema>;

export const androidReleaseCheckIds = [
  'archive',
  'size',
  'signature',
  'certificate',
  'signer',
  'package',
  'build',
  'version',
  'sdk',
  'compatibility',
  'manifest',
] as const;
export type AndroidReleaseCheckId = (typeof androidReleaseCheckIds)[number];

export const androidReleaseCheckSchema = z.strictObject({
  id: z.enum(androidReleaseCheckIds),
  status: z.enum(['ok', 'warning', 'error']),
  label: z.string(),
  message: z.string(),
});
export type AndroidReleaseCheck = z.infer<typeof androidReleaseCheckSchema>;

/** Dry-run result of `POST /android/releases/verify`. */
export const androidReleaseVerificationSchema = z.strictObject({
  ok: z.boolean(),
  checks: z.array(androidReleaseCheckSchema),
  /** Data read from the APK itself; absent when the archive is unreadable. */
  apk: z
    .strictObject({
      applicationId: z.string(),
      versionName: z.string().optional(),
      versionCode: z.number().int(),
      minSdkVersion: z.number().int(),
      targetSdkVersion: z.number().int().optional(),
      debuggable: z.boolean(),
      testOnly: z.boolean(),
      schemes: z.array(z.enum(['v1', 'v2', 'v3'])),
      signerSha256: z.string().optional(),
      signerSubject: z.string().optional(),
      sha256: z.string(),
      sizeBytes: z.number().int(),
    })
    .optional(),
  /** Fields that `publish` would store, declared values completed from the APK. */
  fields: z
    .strictObject({
      applicationId: z.string().optional(),
      versionName: z.string(),
      versionCode: z.number().int(),
      minSupportedVersionCode: z.number().int(),
      minAndroidSdk: z.number().int(),
      releaseNotes: z.array(z.string()),
      gitRevision: z.string().optional(),
      signerSha256: z.string().optional(),
      sha256: z.string().optional(),
      sizeBytes: z.number().int().optional(),
    })
    .optional(),
});
export type AndroidReleaseVerification = z.infer<
  typeof androidReleaseVerificationSchema
>;

export const androidReleaseDownloadPath = '/api/v1/android/release/apk';

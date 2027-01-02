import { z } from 'zod';
import { androidApplicationIdSchema } from './android.js';

/**
 * Build computer ("equipo de compilación"): a helper on a trusted computer
 * pulls build jobs from one or more Photos deployments and runs a fixed
 * pipeline. Jobs carry data only (identity, revision, versionCode), never
 * commands, paths or repositories.
 */
export const androidBuildStages = [
  'deployment',
  'source',
  'web',
  'capacitor',
  'gradle',
  'sign',
  'upload',
  'publish',
] as const;
export type AndroidBuildStage = (typeof androidBuildStages)[number];
export const androidBuildStageSchema = z.enum(androidBuildStages);

export const androidBuildStageLabels: Record<AndroidBuildStage, string> = {
  deployment: 'Configuración del despliegue',
  source: 'Preparación del código fuente',
  web: 'Compilación web',
  capacitor: 'Sincronización de Capacitor',
  gradle: 'Compilando APK con Gradle',
  sign: 'Firma y validación',
  upload: 'Transferencia al servidor',
  publish: 'Publicación de versión',
};

/** `queued` means «Esperando al equipo de compilación». */
export const androidBuildJobStatuses = [
  'queued',
  'claimed',
  'running',
  'published',
  'failed',
  'cancelled',
] as const;
export type AndroidBuildJobStatus = (typeof androidBuildJobStatuses)[number];
export const androidBuildActiveStatuses = [
  'queued',
  'claimed',
  'running',
] as const satisfies readonly AndroidBuildJobStatus[];

/** Eight characters without ambiguous letters, shown as XXXX-XXXX. */
export const androidBuilderCodeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const androidBuilderCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .transform((value) => value.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^[A-HJ-NP-Z2-9]{8}$/));

export const androidBuilderTokenSchema = z
  .string()
  .regex(/^pbr_[A-Za-z0-9_-]{43}$/);

const text = (max: number) =>
  z.string().transform((value) =>
    value
      .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
      .trim()
      .slice(0, max),
  );

const revisionSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{40}$/)
  .transform((value) => value.toLowerCase());

export const androidVersionNameSchema = z
  .string()
  .trim()
  .regex(/^[0-9A-Za-z][0-9A-Za-z._+-]{0,39}$/);

/** Public certificates only; anything with a private key is rejected. */
export const androidCaPemSchema = z
  .string()
  .max(16_000)
  .transform((value) => value.replace(/\r\n?/g, '\n').trim())
  .refine((value) => !/PRIVATE KEY/.test(value), {
    message:
      'El archivo contiene una clave privada. Sube solo el certificado público de la CA.',
  })
  .refine(
    (value) =>
      /^(?:-----BEGIN CERTIFICATE-----\n[A-Za-z0-9+/=\n]+-----END CERTIFICATE-----\s*)+$/.test(
        value,
      ),
    { message: 'Usa uno o varios certificados PEM (BEGIN CERTIFICATE).' },
  );

export const androidDisplayNameSchema = text(50).pipe(
  z.string().min(1).max(50),
);

export const androidBuilderPairSchema = z.strictObject({
  code: androidBuilderCodeSchema,
  name: text(80).pipe(z.string().min(1)),
  helperVersion: androidVersionNameSchema,
});
export type AndroidBuilderPairInput = z.input<typeof androidBuilderPairSchema>;

export interface AndroidBuilderPairing {
  code: string;
  expiresAt: string;
}

/** Returned once to the helper; the server keeps only a hash of the token. */
export interface AndroidBuilderCredentials {
  runnerId: string;
  token: string;
  instanceId: string;
  applicationId: string;
}

/** Permanent Android identity of this deployment. */
export interface AndroidIdentity {
  instanceId: string;
  applicationId: string;
  displayName: string;
  /** Public HTTPS origin the APK connects to. */
  origin: string | null;
  caPem: string | null;
  /** Fixed at the first publication. */
  signerSha256: string | null;
  lockedAt: string | null;
  createdAt: string;
  applicationIdEditable: boolean;
}

export const androidIdentityUpdateSchema = z
  .strictObject({
    applicationId: androidApplicationIdSchema.optional(),
    displayName: androidDisplayNameSchema.optional(),
    caPem: androidCaPemSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Indica al menos un cambio.',
  });
export type AndroidIdentityUpdate = z.input<typeof androidIdentityUpdateSchema>;

export const androidIdentityExportFormat = 'photos-android-identity';
/** Backup of the identity without secrets (the signing key stays on the build computer). */
export const androidIdentityExportSchema = z.strictObject({
  format: z.literal(androidIdentityExportFormat),
  version: z.literal(1),
  instanceId: z.uuid(),
  applicationId: androidApplicationIdSchema,
  displayName: androidDisplayNameSchema,
  caPem: androidCaPemSchema.nullable(),
  signerSha256: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/)
    .transform((value) => value.toLowerCase())
    .nullable(),
  lockedAt: z.iso.datetime({ offset: true }).nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  lastVersionCode: z.number().int().min(0).max(2_100_000_000),
});
export type AndroidIdentityExport = z.input<typeof androidIdentityExportSchema>;

export const androidBuilderHeartbeatSchema = z.strictObject({
  helperVersion: androidVersionNameSchema,
  /** Job the helper is working on; keeps it alive and reports cancellation. */
  activeJobId: z.uuid().optional(),
  /** Helper busy with another instance: only marks it online, never claims a job. */
  busy: z.boolean().optional(),
});
export type AndroidBuilderHeartbeat = z.input<
  typeof androidBuilderHeartbeatSchema
>;

export interface AndroidBuildAssignment {
  jobId: string;
}

export interface AndroidBuilderHeartbeatResult {
  /** New job assigned to this helper, if any. */
  job: AndroidBuildAssignment | null;
  /** Status of `activeJobId`; anything but claimed/running means stop. */
  activeJobStatus?: AndroidBuildJobStatus;
}

/** Everything the helper needs for one job: data only. */
export interface AndroidBuildConfig {
  jobId: string;
  instanceId: string;
  applicationId: string;
  displayName: string;
  origin: string;
  caPem: string | null;
  /** Deployed branch; null when the deployment does not report it. */
  branch: string | null;
  /** Deployed commit; null means «last CI-green commit of the branch». */
  revision: string | null;
  /** Assigned by the server; the published APK must declare it. */
  versionCode: number;
  expectedSignerSha256: string | null;
}

export const androidBuildProgressSchema = z.strictObject({
  stage: androidBuildStageSchema,
  /** Progress within the stage, only when measurable. */
  percent: z.number().min(0).max(100).nullable().default(null),
  message: text(300).optional(),
  /** Commit being built, reported once the source is ready. */
  revision: revisionSchema.optional(),
  versionName: androidVersionNameSchema.optional(),
  /** Lasting note for the administrator (e.g. a signing key was just created). */
  notice: text(300).pipe(z.string().min(1)).optional(),
});
export type AndroidBuildProgressInput = z.input<
  typeof androidBuildProgressSchema
>;

export const androidBuildFailureSchema = z.strictObject({
  stage: androidBuildStageSchema,
  error: text(1000).pipe(z.string().min(1)),
});
export type AndroidBuildFailureInput = z.input<
  typeof androidBuildFailureSchema
>;

/** Sanitized end of the helper log. */
export const androidBuildLogMaxBytes = 64 * 1024;

export interface AndroidBuildStageTiming {
  startedAt: string;
  finishedAt: string | null;
}

export interface AndroidBuildJob {
  id: string;
  status: AndroidBuildJobStatus;
  branch: string | null;
  revision: string | null;
  stage: AndroidBuildStage | null;
  /** Within the current stage; null when not measurable. */
  percent: number | null;
  stages: Partial<Record<AndroidBuildStage, AndroidBuildStageTiming>>;
  message: string | null;
  /** Lasting note from the build computer, kept after the job ends. */
  notice: string | null;
  error: string | null;
  versionName: string | null;
  versionCode: number | null;
  createdAt: string;
  /** When the build computer picked it up. */
  startedAt: string | null;
  updatedAt: string;
  finishedAt: string | null;
  logAvailable: boolean;
}

export interface AndroidBuilderRunner {
  id: string;
  name: string;
  helperVersion: string | null;
  pairedAt: string;
  lastSeenAt: string | null;
  connected: boolean;
}

/** Revision actually deployed, as reported by the deployment environment. */
export interface AndroidDeployedRevision {
  branch: string | null;
  revision: string | null;
}

export interface AndroidBuilderStatus {
  runner: AndroidBuilderRunner | null;
  /** Job queued or in progress. */
  job: AndroidBuildJob | null;
  /** Finished jobs, newest first. */
  history: AndroidBuildJob[];
  identity: AndroidIdentity;
  deployed: AndroidDeployedRevision;
  publishedVersionCode: number | null;
}

/** What the helper sees about itself (`npm run android:builder -- status`). */
export interface AndroidBuilderRunnerState {
  runner: Pick<AndroidBuilderRunner, 'id' | 'name' | 'helperVersion'>;
  instanceId: string;
  applicationId: string;
  displayName: string;
  job: AndroidBuildJob | null;
}

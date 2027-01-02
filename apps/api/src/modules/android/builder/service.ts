import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  type AndroidBuildConfig,
  type AndroidBuilderCredentials,
  type AndroidBuilderHeartbeatResult,
  type AndroidBuilderPairing,
  type AndroidBuilderRunnerState,
  type AndroidBuilderStatus,
  type AndroidBuildJob,
  type AndroidBuildJobStatus,
  type AndroidBuildStage,
  type AndroidDeployedRevision,
  type AndroidIdentity,
  type AndroidIdentityExport,
  androidBuildActiveStatuses,
  androidBuilderCodeAlphabet,
  type androidBuilderHeartbeatSchema,
  type androidBuilderPairSchema,
  androidBuilderTokenSchema,
  type androidBuildFailureSchema,
  androidBuildLogMaxBytes,
  type androidBuildProgressSchema,
  androidIdentityExportFormat,
  type androidIdentityExportSchema,
  type androidIdentityUpdateSchema,
} from '@photos/shared';
import type { z } from 'zod';
import { HttpError } from '../../../common/errors.js';
import type {
  BuilderStore,
  IdentityRecord,
  JobRecord,
  RunnerRecord,
  StageTimings,
} from './store.js';

export const pairingLifetimeMs = 10 * 60_000;
/** A runner polls every few seconds; after this it shows as disconnected. */
export const runnerOnlineMs = 45_000;
/** Claimed or running jobs without a heartbeat for this long fail. */
export const staleJobMs = 15 * 60_000;
const historySize = 10;
const activeStatuses: readonly AndroidBuildJobStatus[] =
  androidBuildActiveStatuses;
const workingStatuses: readonly AndroidBuildJobStatus[] = [
  'claimed',
  'running',
];
export const defaultDisplayName = 'Photos';
/** Prefix of generated package names; the suffix makes each deployment unique. */
export const generatedApplicationIdPrefix = 'dev.julidiossa.photos.i';

export const hashSecret = (value: string) =>
  createHash('sha256').update(value, 'utf8').digest('hex');

function randomCode(alphabet: string, length: number) {
  let code = '';
  for (let index = 0; index < length; index += 1)
    code += alphabet[randomInt(alphabet.length)];
  return code;
}

export function generateApplicationId() {
  return `${generatedApplicationIdPrefix}${randomCode('abcdefghijklmnopqrstuvwxyz234567', 8)}`;
}

/** Redacts credentials and keeps the last 64 KiB of a helper log. */
export function sanitizeBuildLog(text: string) {
  const redacted = text
    .replace(/\r\n?/g, '\n')
    .replace(/[\p{Cc}\p{Cf}]/gu, (char) =>
      char === '\n' || char === '\t' ? char : '',
    )
    .replace(
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
      '[clave privada omitida]',
    )
    .replace(/pbr_[A-Za-z0-9_-]{10,}/g, 'pbr_***')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 ***')
    .replace(/\b(gh[pousr]_|github_pat_)[A-Za-z0-9_]{10,}/g, '$1***')
    .replace(
      /\b([A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET|TOKEN|STOREPASS|KEYPASS)[A-Z0-9_]*)(\s*[=:]\s*)\S+/gi,
      '$1$2***',
    )
    .replace(/(--(?:ks-pass|key-pass|storepass|keypass)[= ])\S+/gi, '$1***');
  const bytes = Buffer.from(redacted, 'utf8');
  if (bytes.length <= androidBuildLogMaxBytes) return redacted;
  const tail = bytes
    .subarray(bytes.length - androidBuildLogMaxBytes + 64)
    .toString('utf8')
    .replace(/^[^\n]*\n?/, '');
  return `[… registro recortado …]\n${tail}`;
}

const invalidPairing = () =>
  new HttpError(
    400,
    'ANDROID_BUILDER_PAIRING_INVALID',
    'El código no es válido o ha caducado. Genera otro en Configuración → Aplicación Android.',
  );
const jobNotFound = () =>
  new HttpError(404, 'ANDROID_BUILD_NOT_FOUND', 'El trabajo no existe.');
const jobClosed = (status: AndroidBuildJobStatus) =>
  new HttpError(
    409,
    'ANDROID_BUILD_CLOSED',
    status === 'cancelled'
      ? 'El trabajo se canceló.'
      : 'El trabajo ya no está en curso.',
  );
const activeConflict = () =>
  new HttpError(
    409,
    'ANDROID_BUILD_ACTIVE',
    'Ya hay una compilación en curso.',
  );

const iso = (value: Date | null) => value?.toISOString() ?? null;

export function publicJob(job: JobRecord): AndroidBuildJob {
  return {
    id: job.id,
    status: job.status,
    branch: job.branch,
    revision: job.revision,
    stage: job.stage,
    percent: job.percent,
    stages: job.stages,
    message: job.message,
    notice: job.notice,
    error: job.error,
    versionName: job.versionName,
    versionCode: job.versionCode,
    createdAt: job.createdAt.toISOString(),
    startedAt: iso(job.claimedAt),
    updatedAt: job.updatedAt.toISOString(),
    finishedAt: iso(job.finishedAt),
    logAvailable: job.logAvailable,
  };
}

/** Closes the running stage and opens `next` (timings for elapsed time). */
function advanceStages(
  stages: StageTimings,
  current: AndroidBuildStage | null,
  next: AndroidBuildStage | null,
  at: Date,
): StageTimings {
  const result: StageTimings = { ...stages };
  const now = at.toISOString();
  const open = current && result[current];
  if (current && current !== next && open && !open.finishedAt)
    result[current] = { ...open, finishedAt: now };
  if (next && !result[next])
    result[next] = { startedAt: now, finishedAt: null };
  return result;
}

export interface PublishedRelease {
  versionCode: number;
  applicationId?: string | undefined;
  signerSha256?: string | undefined;
}

/** What the running deployment knows about itself. */
export interface DeploymentInfo {
  /** Public HTTPS origin of the web app (WEB_ORIGINS). */
  origin: string | null;
  deployed: AndroidDeployedRevision;
  /** ANDROID_APP_ID when explicitly configured (compatibility). */
  configuredApplicationId?: string | undefined;
}

export interface BuilderServiceOptions {
  store: BuilderStore;
  /** Current published release, if any. */
  published: () => Promise<PublishedRelease | undefined>;
  deployment: DeploymentInfo;
  now?: () => Date;
}

/**
 * Permanent Android identity of the deployment, pairing of the build
 * computer and the single-job queue. Stale jobs are closed lazily whenever
 * the queue is read; queued jobs wait for the build computer indefinitely.
 */
export function builderService({
  store,
  published,
  deployment,
  now = () => new Date(),
}: BuilderServiceOptions) {
  const publishedCode = async () => (await published())?.versionCode ?? null;

  /**
   * Identity of this deployment, created once: adopts the package of an
   * already published release, then ANDROID_APP_ID, else a random one.
   */
  async function identity(): Promise<IdentityRecord> {
    const stored = await store.identity();
    if (stored) return stored;
    const release = await published();
    const at = now();
    const adopted = release?.applicationId;
    return store.createIdentity({
      instanceId: randomUUID(),
      applicationId:
        adopted ??
        deployment.configuredApplicationId ??
        generateApplicationId(),
      displayName: defaultDisplayName,
      caPem: null,
      signerSha256: adopted ? (release.signerSha256 ?? null) : null,
      lockedAt: adopted ? at : null,
      lastVersionCode: release?.versionCode ?? 0,
      createdAt: at,
    });
  }

  function publicIdentity(record: IdentityRecord): AndroidIdentity {
    return {
      instanceId: record.instanceId,
      applicationId: record.applicationId,
      displayName: record.displayName,
      origin: deployment.origin,
      caPem: record.caPem,
      signerSha256: record.signerSha256,
      lockedAt: iso(record.lockedAt),
      createdAt: record.createdAt.toISOString(),
      applicationIdEditable: record.lockedAt === null,
    };
  }

  async function updateIdentity(
    patch: z.output<typeof androidIdentityUpdateSchema>,
  ) {
    const current = await identity();
    if (
      patch.applicationId !== undefined &&
      patch.applicationId !== current.applicationId &&
      current.lockedAt
    )
      throw identityLocked();
    const updated = await store.updateIdentity(
      patch.applicationId === current.applicationId
        ? { ...patch, applicationId: undefined }
        : patch,
      now(),
    );
    if (!updated) throw identityLocked();
    return publicIdentity(updated);
  }

  async function exportIdentity(): Promise<AndroidIdentityExport> {
    const record = await identity();
    return {
      format: androidIdentityExportFormat,
      version: 1,
      instanceId: record.instanceId,
      applicationId: record.applicationId,
      displayName: record.displayName,
      caPem: record.caPem,
      signerSha256: record.signerSha256,
      lockedAt: iso(record.lockedAt),
      createdAt: record.createdAt.toISOString(),
      lastVersionCode: record.lastVersionCode,
    };
  }

  /** Restores an exported identity; never overwrites a different published one. */
  async function importIdentity(
    input: z.output<typeof androidIdentityExportSchema>,
  ) {
    const current = await store.identity();
    const release = await published();
    if (
      (current?.lockedAt && current.instanceId !== input.instanceId) ||
      (release?.applicationId && release.applicationId !== input.applicationId)
    )
      throw new HttpError(
        409,
        'ANDROID_IDENTITY_CONFLICT',
        'Este despliegue ya publicó otra aplicación Android. No se puede sustituir su identidad.',
      );
    const at = now();
    const record = await store.replaceIdentity(
      {
        instanceId: input.instanceId,
        applicationId: input.applicationId,
        displayName: input.displayName,
        caPem: input.caPem,
        signerSha256: input.signerSha256 ?? current?.signerSha256 ?? null,
        lockedAt: input.lockedAt
          ? new Date(input.lockedAt)
          : (current?.lockedAt ?? null),
        lastVersionCode: Math.max(
          input.lastVersionCode,
          release?.versionCode ?? 0,
        ),
        createdAt: new Date(input.createdAt),
      },
      at,
    );
    return publicIdentity(record);
  }

  /** ReleaseIdentityStore used by the releases verification. */
  const releaseIdentity = {
    async read() {
      const record = await identity();
      return {
        applicationId: record.applicationId,
        signerSha256: record.signerSha256,
      };
    },
    async recordSigner(signerSha256: string) {
      await store.recordSigner(signerSha256.toLowerCase(), now());
    },
  };

  async function fail(job: JobRecord, error: string, at: Date) {
    return store.updateJob(
      job.id,
      [job.status],
      {
        status: 'failed',
        error,
        stages: advanceStages(job.stages, job.stage, null, at),
        finishedAt: at,
      },
      at,
    );
  }

  /** Active job after closing the one that stopped responding. */
  async function activeJob() {
    const job = await store.activeJob();
    if (!job) return undefined;
    const at = now();
    const last = job.heartbeatAt ?? job.claimedAt ?? job.createdAt;
    if (job.status !== 'queued' && at.getTime() - last.getTime() > staleJobMs) {
      await fail(
        job,
        'El equipo de compilación dejó de responder. La versión publicada no ha cambiado.',
        at,
      );
      return undefined;
    }
    return job;
  }

  async function createPairing(userId: string): Promise<AndroidBuilderPairing> {
    await identity();
    const code = randomCode(androidBuilderCodeAlphabet, 8);
    const expiresAt = new Date(now().getTime() + pairingLifetimeMs);
    await store.createPairing(hashSecret(code), userId, expiresAt);
    return {
      code: `${code.slice(0, 4)}-${code.slice(4)}`,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async function pair(
    input: z.output<typeof androidBuilderPairSchema>,
  ): Promise<AndroidBuilderCredentials> {
    const at = now();
    const pairedBy = await store.consumePairing(hashSecret(input.code), at);
    if (pairedBy === undefined) throw invalidPairing();
    const token = `pbr_${randomBytes(32).toString('base64url')}`;
    const id = randomUUID();
    await store.replaceRunner(
      {
        id,
        name: input.name,
        tokenHash: hashSecret(token),
        helperVersion: input.helperVersion,
        pairedBy,
      },
      at,
    );
    const record = await identity();
    return {
      runnerId: id,
      token,
      instanceId: record.instanceId,
      applicationId: record.applicationId,
    };
  }

  /** Runner for a bearer token; never a user session. */
  async function authenticateRunner(token: string | undefined) {
    if (!token || !androidBuilderTokenSchema.safeParse(token).success)
      return undefined;
    return store.runnerByToken(hashSecret(token));
  }

  async function heartbeat(
    runner: RunnerRecord,
    input: z.output<typeof androidBuilderHeartbeatSchema>,
  ): Promise<AndroidBuilderHeartbeatResult> {
    const at = now();
    await store.touchRunner(runner.id, input.helperVersion, at);
    if (input.activeJobId) {
      const job = await store.job(input.activeJobId);
      if (!job || job.runnerId !== runner.id)
        return { job: null, activeJobStatus: 'cancelled' };
      const alive = workingStatuses.includes(job.status)
        ? await store.updateJob(
            job.id,
            workingStatuses,
            { heartbeatAt: at },
            at,
          )
        : undefined;
      return {
        job: null,
        activeJobStatus:
          alive?.status ?? (await store.job(job.id))?.status ?? 'cancelled',
      };
    }
    if (input.busy) return { job: null };
    const queued = await activeJob();
    if (queued?.status !== 'queued') return { job: null };
    await identity();
    const versionCode = await store.assignVersionCode(
      (await publishedCode()) ?? 0,
      at,
    );
    const claimed = await store.updateJob(
      queued.id,
      ['queued'],
      {
        status: 'claimed',
        runnerId: runner.id,
        versionCode,
        claimedAt: at,
        heartbeatAt: at,
      },
      at,
    );
    return { job: claimed ? { jobId: claimed.id } : null };
  }

  async function ownedJob(runner: RunnerRecord, id: string) {
    const job = await store.job(id);
    if (!job || job.runnerId !== runner.id) throw jobNotFound();
    if (!workingStatuses.includes(job.status)) throw jobClosed(job.status);
    return job;
  }

  async function buildConfig(
    runner: RunnerRecord,
    id: string,
  ): Promise<AndroidBuildConfig> {
    const job = await ownedJob(runner, id);
    const record = await identity();
    if (!deployment.origin)
      throw new HttpError(
        409,
        'ANDROID_IDENTITY_NO_ORIGIN',
        'Este despliegue no tiene un origen HTTPS público.',
      );
    if (job.versionCode === null) throw jobClosed(job.status);
    return {
      jobId: job.id,
      instanceId: record.instanceId,
      applicationId: record.applicationId,
      displayName: record.displayName,
      origin: deployment.origin,
      caPem: record.caPem,
      branch: job.branch,
      revision: job.revision,
      versionCode: job.versionCode,
      expectedSignerSha256: record.signerSha256,
    };
  }

  async function progress(
    runner: RunnerRecord,
    id: string,
    input: z.output<typeof androidBuildProgressSchema>,
  ) {
    const job = await ownedJob(runner, id);
    if (job.revision && input.revision && input.revision !== job.revision)
      throw new HttpError(
        409,
        'ANDROID_BUILD_REVISION_CHANGED',
        'La revisión del trabajo no puede cambiar.',
      );
    const at = now();
    const updated = await store.updateJob(
      job.id,
      workingStatuses,
      {
        status: 'running',
        stage: input.stage,
        percent: input.percent === null ? null : Math.round(input.percent),
        stages: advanceStages(job.stages, job.stage, input.stage, at),
        message: input.message ?? null,
        heartbeatAt: at,
        ...(input.revision ? { revision: input.revision } : {}),
        ...(input.versionName ? { versionName: input.versionName } : {}),
        ...(input.notice ? { notice: input.notice } : {}),
      },
      at,
    );
    if (!updated) throw jobClosed((await store.job(id))?.status ?? 'cancelled');
    return publicJob(updated);
  }

  async function failJob(
    runner: RunnerRecord,
    id: string,
    input: z.output<typeof androidBuildFailureSchema>,
  ) {
    const job = await ownedJob(runner, id);
    const at = now();
    const updated = await store.updateJob(
      job.id,
      workingStatuses,
      {
        status: 'failed',
        stage: input.stage,
        stages: advanceStages(
          advanceStages(job.stages, job.stage, input.stage, at),
          input.stage,
          null,
          at,
        ),
        error: input.error,
        message: null,
        finishedAt: at,
      },
      at,
    );
    if (!updated) throw jobClosed((await store.job(id))?.status ?? 'cancelled');
    return publicJob(updated);
  }

  /** Stores the sanitized log tail of a job run by this helper. */
  async function saveLog(runner: RunnerRecord, id: string, text: string) {
    const job = await store.job(id);
    if (!job || job.runnerId !== runner.id) throw jobNotFound();
    await store.saveLog(id, sanitizeBuildLog(text));
  }

  async function jobLog(id: string) {
    const log = await store.log(id);
    if (log === undefined)
      throw new HttpError(
        404,
        'ANDROID_BUILD_LOG_NOT_FOUND',
        'El equipo de compilación todavía no ha enviado registros de este trabajo.',
      );
    return log;
  }

  /**
   * Runs `publish` for a job of this runner with the versionCode assigned to
   * the job. The job is published only when `publish` succeeds; otherwise it
   * fails at the publish stage and the previous release stays served.
   */
  async function complete<
    T extends { versionName: string; versionCode: number },
  >(
    runner: RunnerRecord,
    id: string,
    declaredRevision: string | undefined,
    publish: (expected: { versionCode: number }) => Promise<T>,
  ) {
    const job = await ownedJob(runner, id);
    const failPublish = async (error: string) => {
      const at = now();
      const current = (await store.job(job.id)) ?? job;
      await store.updateJob(
        job.id,
        workingStatuses,
        {
          status: 'failed',
          stage: 'publish',
          message: null,
          error,
          stages: advanceStages(current.stages, 'publish', null, at),
          finishedAt: at,
        },
        at,
      );
    };
    if (
      job.versionCode === null ||
      (job.revision && declaredRevision?.toLowerCase() !== job.revision)
    ) {
      const message = 'El APK no corresponde a la revisión compilada.';
      await failPublish(message);
      throw new HttpError(422, 'ANDROID_BUILD_REVISION_MISMATCH', message);
    }
    const started = now();
    await store.updateJob(
      job.id,
      workingStatuses,
      {
        status: 'running',
        stage: 'publish',
        percent: null,
        stages: advanceStages(job.stages, job.stage, 'publish', started),
        message: 'Verificando y publicando el APK.',
        heartbeatAt: started,
      },
      started,
    );
    let manifest: T;
    try {
      manifest = await publish({ versionCode: job.versionCode });
    } catch (error) {
      await failPublish(
        error instanceof HttpError
          ? error.message
          : 'No se pudo publicar el APK.',
      );
      throw error;
    }
    const at = now();
    const current = (await store.job(job.id)) ?? job;
    const finished = await store.updateJob(
      job.id,
      workingStatuses,
      {
        status: 'published',
        stage: 'publish',
        percent: 100,
        stages: advanceStages(current.stages, 'publish', null, at),
        message: null,
        versionName: manifest.versionName,
        versionCode: manifest.versionCode,
        finishedAt: at,
      },
      at,
    );
    return { manifest, job: finished ? publicJob(finished) : undefined };
  }

  async function createJob(userId: string) {
    await identity();
    if (!deployment.origin)
      throw new HttpError(
        409,
        'ANDROID_IDENTITY_NO_ORIGIN',
        'Este despliegue no tiene un origen HTTPS público (WEB_ORIGINS).',
      );
    if (!(await store.activeRunner()))
      throw new HttpError(
        409,
        'ANDROID_BUILDER_NOT_PAIRED',
        'Configura primero el equipo de compilación.',
      );
    if (await activeJob()) throw activeConflict();
    const id = randomUUID();
    const inserted = await store.insertJob({
      id,
      branch: deployment.deployed.branch,
      revision: deployment.deployed.revision,
      requestedBy: userId,
      now: now(),
    });
    if (!inserted) throw activeConflict();
    const job = await store.job(id);
    if (!job) throw jobNotFound();
    return publicJob(job);
  }

  async function cancelJob(id: string) {
    const at = now();
    const existing = await store.job(id);
    if (!existing) throw jobNotFound();
    const job = await store.updateJob(
      id,
      activeStatuses,
      {
        status: 'cancelled',
        message: null,
        stages: advanceStages(existing.stages, existing.stage, null, at),
        finishedAt: at,
      },
      at,
    );
    if (job) return publicJob(job);
    throw jobClosed((await store.job(id))?.status ?? existing.status);
  }

  async function revokeRunner() {
    const at = now();
    const revoked = await store.revokeRunner(at);
    const job = await store.activeJob();
    if (job && job.status !== 'queued')
      await store.updateJob(
        job.id,
        workingStatuses,
        {
          status: 'cancelled',
          error: 'Se desconectó el equipo de compilación.',
          stages: advanceStages(job.stages, job.stage, null, at),
          finishedAt: at,
        },
        at,
      );
    return Boolean(revoked);
  }

  async function status(): Promise<AndroidBuilderStatus> {
    const record = await identity();
    // The active job goes first: closing a stale job moves it to the history.
    const job = await activeJob();
    const [runner, history, publishedVersionCode] = await Promise.all([
      store.activeRunner(),
      store.finishedJobs(historySize),
      publishedCode(),
    ]);
    const at = now().getTime();
    return {
      runner: runner
        ? {
            id: runner.id,
            name: runner.name,
            helperVersion: runner.helperVersion,
            pairedAt: runner.createdAt.toISOString(),
            lastSeenAt: iso(runner.lastSeenAt),
            connected:
              runner.lastSeenAt !== null &&
              at - runner.lastSeenAt.getTime() <= runnerOnlineMs,
          }
        : null,
      job: job ? publicJob(job) : null,
      history: history.map(publicJob),
      identity: publicIdentity(record),
      deployed: deployment.deployed,
      publishedVersionCode,
    };
  }

  async function runnerState(
    runner: RunnerRecord,
  ): Promise<AndroidBuilderRunnerState> {
    const [job, record] = await Promise.all([activeJob(), identity()]);
    return {
      runner: {
        id: runner.id,
        name: runner.name,
        helperVersion: runner.helperVersion,
      },
      instanceId: record.instanceId,
      applicationId: record.applicationId,
      displayName: record.displayName,
      job: job && job.runnerId === runner.id ? publicJob(job) : null,
    };
  }

  async function unpairSelf(runner: RunnerRecord) {
    const active = await store.activeRunner();
    if (active?.id !== runner.id) return false;
    return revokeRunner();
  }

  return {
    identity: async () => publicIdentity(await identity()),
    updateIdentity,
    exportIdentity,
    importIdentity,
    releaseIdentity,
    createPairing,
    pair,
    authenticateRunner,
    heartbeat,
    buildConfig,
    progress,
    failJob,
    saveLog,
    jobLog,
    complete,
    ownedJob,
    createJob,
    cancelJob,
    revokeRunner,
    unpairSelf,
    status,
    runnerState,
  };
}

const identityLocked = () =>
  new HttpError(
    409,
    'ANDROID_IDENTITY_LOCKED',
    'El identificador de la aplicación no se puede cambiar después de la primera publicación.',
  );

export type BuilderService = ReturnType<typeof builderService>;

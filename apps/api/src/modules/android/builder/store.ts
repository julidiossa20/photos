import type {
  AndroidBuildJobStatus,
  AndroidBuildStage,
  AndroidBuildStageTiming,
} from '@photos/shared';
import type { DataSource } from 'typeorm';

export interface IdentityRecord {
  instanceId: string;
  applicationId: string;
  displayName: string;
  caPem: string | null;
  signerSha256: string | null;
  lockedAt: Date | null;
  lastVersionCode: number;
  createdAt: Date;
}

export type IdentityPatch = Partial<
  Pick<IdentityRecord, 'applicationId' | 'displayName' | 'caPem'>
>;

export interface RunnerRecord {
  id: string;
  name: string;
  helperVersion: string | null;
  createdAt: Date;
  lastSeenAt: Date | null;
}

export type StageTimings = Partial<
  Record<AndroidBuildStage, AndroidBuildStageTiming>
>;

export interface JobRecord {
  id: string;
  status: AndroidBuildJobStatus;
  branch: string | null;
  revision: string | null;
  runnerId: string | null;
  stage: AndroidBuildStage | null;
  percent: number | null;
  stages: StageTimings;
  message: string | null;
  notice: string | null;
  error: string | null;
  versionName: string | null;
  versionCode: number | null;
  logAvailable: boolean;
  createdAt: Date;
  claimedAt: Date | null;
  heartbeatAt: Date | null;
  updatedAt: Date;
  finishedAt: Date | null;
}

export type JobPatch = Partial<
  Omit<JobRecord, 'id' | 'createdAt' | 'updatedAt' | 'logAvailable'>
>;

export interface NewRunner {
  id: string;
  name: string;
  tokenHash: string;
  helperVersion: string;
  pairedBy: string | null;
}

/**
 * Persistence of the Android identity and the build computer. Each method is
 * one atomic statement or transaction, so concurrent requests cannot create
 * two identities, reuse a pairing code, claim the same job twice, assign the
 * same versionCode twice or keep two active jobs (partial unique index).
 */
export interface BuilderStore {
  identity(): Promise<IdentityRecord | undefined>;
  /** Inserts the identity unless one exists; returns the stored one. */
  createIdentity(identity: IdentityRecord): Promise<IdentityRecord>;
  /** Replaces the stored identity (import). */
  replaceIdentity(identity: IdentityRecord, now: Date): Promise<IdentityRecord>;
  /** `applicationId` changes only while the identity is not locked. */
  updateIdentity(
    patch: IdentityPatch,
    now: Date,
  ): Promise<IdentityRecord | undefined>;
  /** Fixes the signer and locks the identity if it had no signer yet. */
  recordSigner(signerSha256: string, now: Date): Promise<void>;
  /** max(published, last assigned) + 1, stored atomically. */
  assignVersionCode(publishedVersionCode: number, now: Date): Promise<number>;

  /** Stores a new code and discards unused ones. */
  createPairing(
    codeHash: string,
    userId: string,
    expiresAt: Date,
  ): Promise<void>;
  /**
   * Marks the code used and returns who created it (null if that account no
   * longer exists); undefined when the code is unknown, used or expired.
   */
  consumePairing(
    codeHash: string,
    now: Date,
  ): Promise<string | null | undefined>;
  /** Revokes the previous runner and stores the new one. */
  replaceRunner(runner: NewRunner, now: Date): Promise<void>;
  runnerByToken(tokenHash: string): Promise<RunnerRecord | undefined>;
  activeRunner(): Promise<RunnerRecord | undefined>;
  touchRunner(id: string, helperVersion: string, now: Date): Promise<void>;
  /** Revokes the active runner; returns its id. */
  revokeRunner(now: Date): Promise<string | undefined>;

  /** False when another job is already active. */
  insertJob(job: {
    id: string;
    branch: string | null;
    revision: string | null;
    requestedBy: string;
    now: Date;
  }): Promise<boolean>;
  job(id: string): Promise<JobRecord | undefined>;
  activeJob(): Promise<JobRecord | undefined>;
  finishedJobs(limit: number): Promise<JobRecord[]>;
  /** Applies the patch only while the job is in one of `from`. */
  updateJob(
    id: string,
    from: readonly AndroidBuildJobStatus[],
    patch: JobPatch,
    now: Date,
  ): Promise<JobRecord | undefined>;
  saveLog(id: string, log: string): Promise<void>;
  log(id: string): Promise<string | undefined>;
}

type Row = Record<string, unknown>;
const date = (value: unknown) =>
  value == null ? null : new Date(value as string);
/** UPDATE ... RETURNING may come back as [rows, affected]. */
const rowsOf = (result: unknown): Row[] =>
  Array.isArray(result) && Array.isArray(result[0])
    ? (result[0] as Row[])
    : (result as Row[]);

const identityColumns =
  'instance_id, application_id, display_name, ca_pem, signer_sha256, locked_at, last_version_code, created_at';
const runnerColumns = 'id, name, helper_version, created_at, last_seen_at';
const jobColumns =
  'id, status, branch, revision, runner_id, stage, percent, stages, message, notice, error, version_name, version_code, (log_tail IS NOT NULL) AS log_available, created_at, claimed_at, heartbeat_at, updated_at, finished_at';

function identityRecord(row: Row): IdentityRecord {
  return {
    instanceId: row.instance_id as string,
    applicationId: row.application_id as string,
    displayName: row.display_name as string,
    caPem: (row.ca_pem as string | null) ?? null,
    signerSha256: (row.signer_sha256 as string | null) ?? null,
    lockedAt: date(row.locked_at),
    lastVersionCode: Number(row.last_version_code ?? 0),
    createdAt: new Date(row.created_at as string),
  };
}

function runnerRecord(row: Row): RunnerRecord {
  return {
    id: row.id as string,
    name: row.name as string,
    helperVersion: (row.helper_version as string | null) ?? null,
    createdAt: new Date(row.created_at as string),
    lastSeenAt: date(row.last_seen_at),
  };
}

function jobRecord(row: Row): JobRecord {
  const stages =
    typeof row.stages === 'string' ? JSON.parse(row.stages) : row.stages;
  return {
    id: row.id as string,
    status: row.status as AndroidBuildJobStatus,
    branch: (row.branch as string | null) ?? null,
    revision: (row.revision as string | null) ?? null,
    runnerId: (row.runner_id as string | null) ?? null,
    stage: (row.stage as AndroidBuildStage | null) ?? null,
    percent: row.percent == null ? null : Number(row.percent),
    stages: (stages as StageTimings | null) ?? {},
    message: (row.message as string | null) ?? null,
    notice: (row.notice as string | null) ?? null,
    error: (row.error as string | null) ?? null,
    versionName: (row.version_name as string | null) ?? null,
    versionCode: row.version_code == null ? null : Number(row.version_code),
    logAvailable: Boolean(row.log_available),
    createdAt: new Date(row.created_at as string),
    claimedAt: date(row.claimed_at),
    heartbeatAt: date(row.heartbeat_at),
    updatedAt: new Date(row.updated_at as string),
    finishedAt: date(row.finished_at),
  };
}

const patchColumns: Record<keyof JobPatch, string> = {
  status: 'status',
  branch: 'branch',
  revision: 'revision',
  runnerId: 'runner_id',
  stage: 'stage',
  percent: 'percent',
  stages: 'stages',
  message: 'message',
  notice: 'notice',
  error: 'error',
  versionName: 'version_name',
  versionCode: 'version_code',
  claimedAt: 'claimed_at',
  heartbeatAt: 'heartbeat_at',
  finishedAt: 'finished_at',
};

const uniqueViolation = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error as { code: unknown }).code === '23505';

export function postgresBuilderStore(db: DataSource): BuilderStore {
  async function identity() {
    const rows: Row[] = await db.query(
      `SELECT ${identityColumns} FROM public.android_identity`,
    );
    return rows[0] ? identityRecord(rows[0]) : undefined;
  }
  const identityValues = (record: IdentityRecord) => [
    record.instanceId,
    record.applicationId,
    record.displayName,
    record.caPem,
    record.signerSha256,
    record.lockedAt,
    record.lastVersionCode,
    record.createdAt,
  ];

  return {
    identity,
    async createIdentity(record) {
      await db.query(
        `INSERT INTO public.android_identity
           (instance_id, application_id, display_name, ca_pem, signer_sha256, locked_at, last_version_code, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
         ON CONFLICT (singleton) DO NOTHING`,
        identityValues(record),
      );
      const stored = await identity();
      if (!stored) throw new Error('Android identity was not stored');
      return stored;
    },
    async replaceIdentity(record, now) {
      const rows = rowsOf(
        await db.query(
          `INSERT INTO public.android_identity
             (instance_id, application_id, display_name, ca_pem, signer_sha256, locked_at, last_version_code, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (singleton) DO UPDATE SET
             instance_id = EXCLUDED.instance_id,
             application_id = EXCLUDED.application_id,
             display_name = EXCLUDED.display_name,
             ca_pem = EXCLUDED.ca_pem,
             signer_sha256 = EXCLUDED.signer_sha256,
             locked_at = EXCLUDED.locked_at,
             last_version_code = GREATEST(public.android_identity.last_version_code, EXCLUDED.last_version_code),
             created_at = EXCLUDED.created_at,
             updated_at = EXCLUDED.updated_at
           RETURNING ${identityColumns}`,
          [...identityValues(record), now],
        ),
      );
      return identityRecord(rows[0] as Row);
    },
    async updateIdentity(patch, now) {
      const columns = {
        applicationId: 'application_id',
        displayName: 'display_name',
        caPem: 'ca_pem',
      } as const;
      const entries = (Object.keys(columns) as (keyof IdentityPatch)[])
        .filter((key) => patch[key] !== undefined)
        .map((key) => [columns[key], patch[key]] as const);
      const rows = rowsOf(
        await db.query(
          `UPDATE public.android_identity
              SET ${[...entries.map(([column], index) => `${column} = $${index + 2}`), 'updated_at = $1'].join(', ')}
            WHERE ${patch.applicationId !== undefined ? 'locked_at IS NULL' : 'true'}
            RETURNING ${identityColumns}`,
          [now, ...entries.map(([, value]) => value)],
        ),
      );
      return rows[0] ? identityRecord(rows[0]) : undefined;
    },
    async recordSigner(signerSha256, now) {
      await db.query(
        `UPDATE public.android_identity
            SET signer_sha256 = $1, locked_at = COALESCE(locked_at, $2), updated_at = $2
          WHERE signer_sha256 IS NULL`,
        [signerSha256, now],
      );
    },
    async assignVersionCode(publishedVersionCode, now) {
      const rows = rowsOf(
        await db.query(
          `UPDATE public.android_identity
              SET last_version_code = GREATEST(last_version_code, $1) + 1, updated_at = $2
            RETURNING last_version_code`,
          [publishedVersionCode, now],
        ),
      );
      if (!rows[0]) throw new Error('Android identity is missing');
      return Number(rows[0].last_version_code);
    },

    async createPairing(codeHash, userId, expiresAt) {
      await db.transaction(async (manager) => {
        await manager.query(
          'DELETE FROM public.android_build_pairings WHERE used_at IS NULL OR expires_at < now()',
        );
        await manager.query(
          'INSERT INTO public.android_build_pairings (code_hash, created_by, expires_at) VALUES ($1, $2, $3)',
          [codeHash, userId, expiresAt],
        );
      });
    },
    async consumePairing(codeHash, now) {
      const rows = rowsOf(
        await db.query(
          `UPDATE public.android_build_pairings SET used_at = $2
            WHERE code_hash = $1 AND used_at IS NULL AND expires_at > $2
            RETURNING created_by`,
          [codeHash, now],
        ),
      );
      return rows[0]
        ? ((rows[0].created_by as string | null) ?? null)
        : undefined;
    },
    async replaceRunner(runner, now) {
      await db.transaction(async (manager) => {
        await manager.query(
          'UPDATE public.android_build_runners SET revoked_at = $1 WHERE revoked_at IS NULL',
          [now],
        );
        await manager.query(
          `INSERT INTO public.android_build_runners
             (id, name, token_hash, helper_version, paired_by, created_at, last_seen_at)
           VALUES ($1, $2, $3, $4, $5, $6, $6)`,
          [
            runner.id,
            runner.name,
            runner.tokenHash,
            runner.helperVersion,
            runner.pairedBy,
            now,
          ],
        );
      });
    },
    async runnerByToken(tokenHash) {
      const rows: Row[] = await db.query(
        `SELECT ${runnerColumns} FROM public.android_build_runners
          WHERE token_hash = $1 AND revoked_at IS NULL`,
        [tokenHash],
      );
      return rows[0] ? runnerRecord(rows[0]) : undefined;
    },
    async activeRunner() {
      const rows: Row[] = await db.query(
        `SELECT ${runnerColumns} FROM public.android_build_runners WHERE revoked_at IS NULL`,
      );
      return rows[0] ? runnerRecord(rows[0]) : undefined;
    },
    async touchRunner(id, helperVersion, now) {
      await db.query(
        `UPDATE public.android_build_runners SET last_seen_at = $2, helper_version = $3
          WHERE id = $1 AND revoked_at IS NULL`,
        [id, now, helperVersion],
      );
    },
    async revokeRunner(now) {
      const rows = rowsOf(
        await db.query(
          `UPDATE public.android_build_runners SET revoked_at = $1
            WHERE revoked_at IS NULL RETURNING id`,
          [now],
        ),
      );
      return rows[0]?.id as string | undefined;
    },

    async insertJob({ id, branch, revision, requestedBy, now }) {
      try {
        await db.query(
          `INSERT INTO public.android_build_jobs (id, status, branch, revision, requested_by, created_at, updated_at)
           VALUES ($1, 'queued', $2, $3, $4, $5, $5)`,
          [id, branch, revision, requestedBy, now],
        );
        return true;
      } catch (error) {
        if (uniqueViolation(error)) return false;
        throw error;
      }
    },
    async job(id) {
      const rows: Row[] = await db.query(
        `SELECT ${jobColumns} FROM public.android_build_jobs WHERE id = $1`,
        [id],
      );
      return rows[0] ? jobRecord(rows[0]) : undefined;
    },
    async activeJob() {
      const rows: Row[] = await db.query(
        `SELECT ${jobColumns} FROM public.android_build_jobs
          WHERE status IN ('queued', 'claimed', 'running')`,
      );
      return rows[0] ? jobRecord(rows[0]) : undefined;
    },
    async finishedJobs(limit) {
      const rows: Row[] = await db.query(
        `SELECT ${jobColumns} FROM public.android_build_jobs
          WHERE status NOT IN ('queued', 'claimed', 'running')
          ORDER BY created_at DESC LIMIT $1`,
        [limit],
      );
      return rows.map(jobRecord);
    },
    async updateJob(id, from, patch, now) {
      const entries = Object.entries(patch)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [
          patchColumns[key as keyof JobPatch],
          key === 'stages' ? JSON.stringify(value) : value,
        ]);
      const assignments = entries.map(
        ([column], index) =>
          `${column} = $${index + 4}${column === 'stages' ? '::jsonb' : ''}`,
      );
      const rows = rowsOf(
        await db.query(
          `UPDATE public.android_build_jobs
              SET ${[...assignments, 'updated_at = $3'].join(', ')}
            WHERE id = $1 AND status = ANY($2::text[])
            RETURNING ${jobColumns}`,
          [id, [...from], now, ...entries.map(([, value]) => value)],
        ),
      );
      return rows[0] ? jobRecord(rows[0]) : undefined;
    },
    async saveLog(id, log) {
      await db.query(
        'UPDATE public.android_build_jobs SET log_tail = $2 WHERE id = $1',
        [id, log],
      );
    },
    async log(id) {
      const rows: Row[] = await db.query(
        'SELECT log_tail FROM public.android_build_jobs WHERE id = $1',
        [id],
      );
      return (rows[0]?.log_tail as string | null | undefined) ?? undefined;
    },
  };
}

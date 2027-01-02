import { randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { UserProfile } from '@photos/shared';
import cookieParser from 'cookie-parser';
import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { unauthorized } from '../src/common/errors.js';
import { readConfig } from '../src/config/env.js';
import { errorHandler } from '../src/middlewares/error-handler.js';
import { deploymentInfo } from '../src/modules/android/builder/index.js';
import { androidBuilderRoutes } from '../src/modules/android/builder/routes.js';
import {
  builderService,
  type DeploymentInfo,
  hashSecret,
  sanitizeBuildLog,
  staleJobMs,
} from '../src/modules/android/builder/service.js';
import type {
  BuilderStore,
  IdentityRecord,
  JobRecord,
  RunnerRecord,
} from '../src/modules/android/builder/store.js';
import {
  androidReleases,
  releasePolicy,
} from '../src/modules/android/releases.js';
import { androidRoutes } from '../src/modules/android/routes.js';
import type { AuthService } from '../src/modules/auth/service.js';
import { apkFixture, createSigner } from './fixtures/apk.js';

const prefix = '/api/v1/android';
const origin = 'http://localhost:5173';
const publicOrigin = 'https://photos.example.test';
const config = readConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/photos_test',
  JWT_SECRET: randomBytes(32).toString('base64url'),
  WEB_ORIGINS: origin,
  LOG_LEVEL: 'silent',
});
const admin: UserProfile = {
  id: randomUUID(),
  email: 'admin@example.test',
  name: 'Admin',
  role: 'ADMIN',
  createdAt: new Date(0).toISOString(),
};
const appId = 'dev.julidiossa.photos.itest2345';
const signer = createSigner('ec');
const apk = (versionCode: number, packageName = appId) =>
  apkFixture({
    signer,
    manifest: { versionCode, versionName: `1.0.${versionCode}`, packageName },
  });
const revision = 'b'.repeat(40);
const pem = `-----BEGIN CERTIFICATE-----\n${'QUJD'.repeat(16)}\n-----END CERTIFICATE-----`;

/** In-memory BuilderStore with the same guarantees as the SQL version. */
function memoryStore() {
  let identity: IdentityRecord | undefined;
  const pairings = new Map<
    string,
    { createdBy: string; expiresAt: Date; usedAt?: Date }
  >();
  const runners: (RunnerRecord & { tokenHash: string; revokedAt?: Date })[] =
    [];
  const jobs = new Map<string, JobRecord>();
  const logs = new Map<string, string>();
  const active = (job: JobRecord) =>
    ['queued', 'claimed', 'running'].includes(job.status);
  const copy = (job: JobRecord) => ({
    ...job,
    stages: structuredClone(job.stages),
    logAvailable: logs.has(job.id),
  });
  const store: BuilderStore = {
    async identity() {
      return identity && { ...identity };
    },
    async createIdentity(record) {
      identity ??= { ...record };
      return { ...identity };
    },
    async replaceIdentity(record) {
      identity = {
        ...record,
        lastVersionCode: Math.max(
          record.lastVersionCode,
          identity?.lastVersionCode ?? 0,
        ),
      };
      return { ...identity };
    },
    async updateIdentity(patch) {
      if (!identity) return undefined;
      if (patch.applicationId !== undefined && identity.lockedAt)
        return undefined;
      for (const [key, value] of Object.entries(patch))
        if (value !== undefined) Object.assign(identity, { [key]: value });
      return { ...identity };
    },
    async recordSigner(signerSha256, now) {
      if (!identity || identity.signerSha256) return;
      identity.signerSha256 = signerSha256;
      identity.lockedAt ??= now;
    },
    async assignVersionCode(published) {
      if (!identity) throw new Error('missing identity');
      identity.lastVersionCode =
        Math.max(identity.lastVersionCode, published) + 1;
      return identity.lastVersionCode;
    },
    async createPairing(codeHash, userId, expiresAt) {
      for (const [key, value] of pairings)
        if (!value.usedAt) pairings.delete(key);
      pairings.set(codeHash, { createdBy: userId, expiresAt });
    },
    async consumePairing(codeHash, now) {
      const pairing = pairings.get(codeHash);
      if (!pairing || pairing.usedAt || pairing.expiresAt <= now)
        return undefined;
      pairing.usedAt = now;
      return pairing.createdBy;
    },
    async replaceRunner(runner, now) {
      for (const item of runners) item.revokedAt ??= now;
      runners.push({
        id: runner.id,
        name: runner.name,
        tokenHash: runner.tokenHash,
        helperVersion: runner.helperVersion,
        createdAt: now,
        lastSeenAt: now,
      });
    },
    async runnerByToken(tokenHash) {
      return runners.find(
        (item) => item.tokenHash === tokenHash && !item.revokedAt,
      );
    },
    async activeRunner() {
      return runners.find((item) => !item.revokedAt);
    },
    async touchRunner(id, helperVersion, now) {
      const runner = runners.find((item) => item.id === id && !item.revokedAt);
      if (!runner) return;
      runner.lastSeenAt = now;
      runner.helperVersion = helperVersion;
    },
    async revokeRunner(now) {
      const runner = runners.find((item) => !item.revokedAt);
      if (runner) runner.revokedAt = now;
      return runner?.id;
    },
    async insertJob({ id, branch, revision, now }) {
      if ([...jobs.values()].some(active)) return false;
      jobs.set(id, {
        id,
        status: 'queued',
        branch,
        revision,
        runnerId: null,
        stage: null,
        percent: null,
        stages: {},
        message: null,
        notice: null,
        error: null,
        versionName: null,
        versionCode: null,
        logAvailable: false,
        createdAt: now,
        claimedAt: null,
        heartbeatAt: null,
        updatedAt: now,
        finishedAt: null,
      });
      return true;
    },
    async job(id) {
      const job = jobs.get(id);
      return job && copy(job);
    },
    async activeJob() {
      const job = [...jobs.values()].find(active);
      return job && copy(job);
    },
    async finishedJobs(limit) {
      return [...jobs.values()]
        .filter((job) => !active(job))
        .reverse()
        .slice(0, limit)
        .map(copy);
    },
    async updateJob(id, from, patch, now) {
      const job = jobs.get(id);
      if (!job || !from.includes(job.status)) return undefined;
      Object.assign(
        job,
        Object.fromEntries(
          Object.entries(patch).filter(([, value]) => value !== undefined),
        ),
        { updatedAt: now },
      );
      return copy(job);
    },
    async saveLog(id, log) {
      logs.set(id, log);
    },
    async log(id) {
      return logs.get(id);
    },
  };
  return {
    store,
    runners,
    pairings,
    jobs,
    logs,
    identity: () => identity,
  };
}

let workspace: string;
let clock: number;
let memory: ReturnType<typeof memoryStore>;
let releases: ReturnType<typeof androidReleases>;
let deployment: DeploymentInfo;

function app() {
  const service = builderService({
    store: memory.store,
    published: () => releases.current(),
    deployment,
    now: () => new Date(clock),
  });
  releases = androidReleases(
    join(workspace, 'releases'),
    releasePolicy({}, service.releaseIdentity),
  );
  const auth = {
    async authenticate(token: string) {
      if (token !== 'admin-session') throw unauthorized();
      return { user: admin, sessionId: randomUUID() };
    },
  } as unknown as AuthService;
  const server = express();
  server.use(cookieParser());
  server.use(express.json());
  server.use(
    `${prefix}/builder`,
    androidBuilderRoutes(auth, config, service, releases),
  );
  server.use(prefix, androidRoutes(auth, config, releases));
  server.use(
    (e: unknown, _q: unknown, _r: unknown, n: (e: unknown) => void) => {
      console.error('ERR', e);
      n(e);
    },
    errorHandler(pino({ level: 'silent' })),
  );
  return server;
}

const asAdmin = (test: request.Test) =>
  test.set('Authorization', 'Bearer admin-session');
/** Browser session: cookie plus the CSRF origin and header. */
const asWebAdmin = (test: request.Test) =>
  test
    .set('Cookie', 'photos_access=admin-session')
    .set('Origin', origin)
    .set('X-CSRF-Protection', '1');
const status = async (server: express.Express) =>
  (await asAdmin(request(server).get(`${prefix}/builder`)).expect(200)).body;

async function paired(server: express.Express) {
  const { body: pairing } = await asAdmin(
    request(server).post(`${prefix}/builder/pairing`),
  ).expect(201);
  const { body } = await request(server)
    .post(`${prefix}/builder/runner/pair`)
    .send({ code: pairing.code, name: 'Portátil', helperVersion: '1.0.0' })
    .expect(201);
  return { pairing, credentials: body, token: body.token as string };
}

const heartbeat = (
  server: express.Express,
  token: string,
  body: Record<string, unknown> = {},
) =>
  request(server)
    .post(`${prefix}/builder/runner/heartbeat`)
    .set('Authorization', `Bearer ${token}`)
    .send({ helperVersion: '1.0.0', ...body });

const runnerCall = (test: request.Test, token: string) =>
  test.set('Authorization', `Bearer ${token}`);

async function write(name: string, data: Buffer) {
  await fs.writeFile(join(workspace, name), data);
  return join(workspace, name);
}

beforeEach(async () => {
  workspace = await fs.mkdtemp(
    join(await fs.realpath(tmpdir()), 'photos-builder-'),
  );
  memory = memoryStore();
  deployment = {
    origin: publicOrigin,
    deployed: { branch: 'develop', revision },
    configuredApplicationId: appId,
  };
  clock = Date.parse('2027-01-02T10:00:00Z');
});

afterEach(async () => {
  await fs.rm(workspace, { recursive: true, force: true });
});

describe('identidad Android de la instancia', () => {
  it('genera un paquete propio una sola vez y lo bloquea al publicar', async () => {
    deployment.configuredApplicationId = undefined;
    const server = app();
    const first = await status(server);
    expect(first.identity).toMatchObject({
      displayName: 'Photos',
      origin: publicOrigin,
      signerSha256: null,
      lockedAt: null,
      applicationIdEditable: true,
    });
    expect(first.identity.applicationId).toMatch(
      /^dev\.julidiossa\.photos\.i[a-z2-7]{8}$/,
    );
    expect((await status(server)).identity.instanceId).toBe(
      first.identity.instanceId,
    );
    expect(first.deployed).toEqual({ branch: 'develop', revision });

    await asWebAdmin(request(server).patch(`${prefix}/builder/identity`))
      .send({ applicationId: appId, displayName: 'Family', caPem: pem })
      .expect(200);
    await releases.publish(await write('one.apk', apk(1)));
    const locked = (await status(server)).identity;
    expect(locked).toMatchObject({
      applicationId: appId,
      displayName: 'Family',
      caPem: pem,
      applicationIdEditable: false,
      signerSha256: signer.sha256,
    });
    const rejected = await asAdmin(
      request(server).patch(`${prefix}/builder/identity`),
    )
      .send({ applicationId: 'dev.julidiossa.photos.iother234' })
      .expect(409);
    expect(rejected.body.error.code).toBe('ANDROID_IDENTITY_LOCKED');
    await asAdmin(request(server).patch(`${prefix}/builder/identity`))
      .send({ displayName: 'Family 2' })
      .expect(200);
    await expect(
      releases.publish(await write('other.apk', apk(2, 'dev.other.app'))),
    ).rejects.toMatchObject({ code: 'ANDROID_APK_REJECTED' });
  });

  it('adopta el paquete y la firma de una versión ya publicada', async () => {
    deployment.configuredApplicationId = undefined;
    const previous = androidReleases(
      join(workspace, 'releases'),
      releasePolicy({ ANDROID_APP_ID: 'dev.legacy.photos' }),
    );
    await previous.publish(
      await write('legacy.apk', apk(7, 'dev.legacy.photos')),
    );
    const { identity } = await status(app());
    expect(identity).toMatchObject({
      applicationId: 'dev.legacy.photos',
      signerSha256: signer.sha256,
      applicationIdEditable: false,
    });
    expect(memory.identity()?.lastVersionCode).toBe(7);
  });

  it('rechaza una CA con clave privada', async () => {
    const server = app();
    await asAdmin(request(server).patch(`${prefix}/builder/identity`))
      .send({
        caPem: `${pem}\n-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----`,
      })
      .expect(400);
    expect((await status(server)).identity.caPem).toBeNull();
  });

  it('exporta e importa la identidad sin crear otra', async () => {
    const server = app();
    const { body: exported } = await asAdmin(
      request(server).get(`${prefix}/builder/identity/export`),
    ).expect(200);
    expect(exported).toMatchObject({
      format: 'photos-android-identity',
      version: 1,
      applicationId: appId,
    });
    expect(JSON.stringify(exported)).not.toMatch(/token|password|key"/i);

    memory = memoryStore();
    const restored = app();
    await asAdmin(request(restored).post(`${prefix}/builder/identity/import`))
      .send({ ...exported, lastVersionCode: 9 })
      .expect(200);
    const { identity } = await status(restored);
    expect(identity.instanceId).toBe(exported.instanceId);
    expect(memory.identity()?.lastVersionCode).toBe(9);

    await releases.publish(await write('one.apk', apk(10)));
    const conflict = await asAdmin(
      request(restored).post(`${prefix}/builder/identity/import`),
    )
      .send({ ...exported, instanceId: randomUUID() })
      .expect(409);
    expect(conflict.body.error.code).toBe('ANDROID_IDENTITY_CONFLICT');
  });

  it('lee el origen público y la revisión desplegada del entorno', () => {
    expect(
      deploymentInfo(
        { WEB_ORIGINS: ['http://localhost:8080', publicOrigin] },
        {
          APP_REVISION: 'ABCDEF0123456789ABCDEF0123456789ABCDEF01',
          APP_BRANCH: 'refs/heads/release/2027',
          ANDROID_APP_ID: 'dev.example.app',
        },
      ),
    ).toEqual({
      origin: publicOrigin,
      deployed: {
        revision: 'abcdef0123456789abcdef0123456789abcdef01',
        branch: 'release/2027',
      },
      configuredApplicationId: 'dev.example.app',
    });
    expect(
      deploymentInfo(
        { WEB_ORIGINS: [origin] },
        { APP_REVISION: 'main', APP_BRANCH: '../x' },
      ),
    ).toEqual({
      origin: null,
      deployed: { revision: null, branch: null },
      configuredApplicationId: undefined,
    });
  });
});

describe('emparejamiento del equipo de compilación', () => {
  it('canjea el código una sola vez y guarda solo el hash del token', async () => {
    const server = app();
    const { pairing, credentials, token } = await paired(server);
    expect(pairing.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(Date.parse(pairing.expiresAt) - clock).toBe(10 * 60_000);
    expect(token).toMatch(/^pbr_[A-Za-z0-9_-]{43}$/);
    expect(credentials).toMatchObject({
      applicationId: appId,
      instanceId: memory.identity()?.instanceId,
    });
    expect(memory.runners[0]?.tokenHash).toBe(hashSecret(token));
    expect(JSON.stringify(memory.runners)).not.toContain(token);
    expect(JSON.stringify([...memory.pairings])).not.toContain(
      pairing.code.replace('-', ''),
    );
    await request(server)
      .post(`${prefix}/builder/runner/pair`)
      .send({ code: pairing.code, name: 'Otro', helperVersion: '1.0.0' })
      .expect(400);
    await heartbeat(server, token).expect(200);
  });

  it('rechaza un código caducado', async () => {
    const server = app();
    const { body } = await asAdmin(
      request(server).post(`${prefix}/builder/pairing`),
    ).expect(201);
    clock += 10 * 60_000 + 1;
    const response = await request(server)
      .post(`${prefix}/builder/runner/pair`)
      .send({
        code: body.code.toLowerCase(),
        name: 'PC',
        helperVersion: '1.0.0',
      })
      .expect(400);
    expect(response.body.error.code).toBe('ANDROID_BUILDER_PAIRING_INVALID');
  });

  it('revoca el token y cancela su trabajo', async () => {
    const server = app();
    const { token } = await paired(server);
    const { body: job } = await asAdmin(
      request(server).post(`${prefix}/builder/jobs`),
    ).expect(201);
    await heartbeat(server, token).expect(200);
    await asWebAdmin(request(server).delete(`${prefix}/builder/runner`)).expect(
      200,
      { revoked: true },
    );
    await heartbeat(server, token).expect(401);
    expect(memory.jobs.get(job.id)?.status).toBe('cancelled');
    expect((await status(server)).runner).toBeNull();
  });

  it('exige CSRF en las acciones web y rol de administrador', async () => {
    const server = app();
    const rejected = await request(server)
      .post(`${prefix}/builder/pairing`)
      .set('Cookie', 'photos_access=admin-session')
      .expect(403);
    expect(rejected.body.error.code).toBe('CSRF_REJECTED');
    await asWebAdmin(request(server).post(`${prefix}/builder/pairing`)).expect(
      201,
    );
    await asWebAdmin(request(server).get(`${prefix}/builder`)).expect(200);
    admin.role = 'USER';
    try {
      await asAdmin(request(server).post(`${prefix}/builder/pairing`)).expect(
        403,
      );
      await asAdmin(
        request(server).get(`${prefix}/builder/identity/export`),
      ).expect(403);
    } finally {
      admin.role = 'ADMIN';
    }
  });
});

describe('ámbito del token del equipo', () => {
  it('no sirve fuera de los endpoints del equipo ni acepta sesiones de usuario', async () => {
    const server = app();
    const { token } = await paired(server);
    const runner = (test: request.Test) => runnerCall(test, token);
    await runner(request(server).get(`${prefix}/builder`)).expect(401);
    await runner(request(server).post(`${prefix}/builder/jobs`)).expect(401);
    await runner(
      request(server).get(`${prefix}/builder/identity/export`),
    ).expect(401);
    await runner(request(server).get(`${prefix}/releases`)).expect(401);
    await heartbeat(server, 'admin-session').expect(401);
    await request(server)
      .get(`${prefix}/builder/runner/me`)
      .set('Cookie', 'photos_access=admin-session')
      .expect(401);
    const { body } = await runner(
      request(server).get(`${prefix}/builder/runner/me`),
    ).expect(200);
    expect(body).toMatchObject({ applicationId: appId, job: null });
  });
});

describe('cola de compilación', () => {
  it('espera al equipo, asigna versionCode y entrega solo datos', async () => {
    const server = app();
    const { token } = await paired(server);
    await releases.publish(await write('four.apk', apk(4)));
    const record = memory.identity();
    if (record) record.lastVersionCode = 6;
    const { body: job } = await asAdmin(
      request(server).post(`${prefix}/builder/jobs`),
    ).expect(201);
    expect(job).toMatchObject({
      status: 'queued',
      branch: 'develop',
      revision,
      percent: null,
      versionCode: null,
    });
    const second = await asAdmin(
      request(server).post(`${prefix}/builder/jobs`),
    ).expect(409);
    expect(second.body.error.code).toBe('ANDROID_BUILD_ACTIVE');

    clock += 24 * 60 * 60_000;
    expect((await status(server)).job).toMatchObject({ status: 'queued' });

    expect(
      (await heartbeat(server, token, { busy: true }).expect(200)).body,
    ).toEqual({ job: null });
    expect((await status(server)).job).toMatchObject({ status: 'queued' });
    const { body } = await heartbeat(server, token).expect(200);
    expect(body).toEqual({ job: { jobId: job.id } });
    expect((await heartbeat(server, token)).body.job).toBeNull();
    const { body: buildConfig } = await runnerCall(
      request(server).get(
        `${prefix}/builder/runner/jobs/${job.id}/build-config`,
      ),
      token,
    ).expect(200);
    expect(buildConfig).toEqual({
      jobId: job.id,
      instanceId: memory.identity()?.instanceId,
      applicationId: appId,
      displayName: 'Photos',
      origin: publicOrigin,
      caPem: null,
      branch: 'develop',
      revision,
      versionCode: 7,
      expectedSignerSha256: signer.sha256,
    });
  });

  it('registra etapas con inicio y porcentaje solo cuando es medible', async () => {
    const server = app();
    const { token } = await paired(server);
    const { body: job } = await asAdmin(
      request(server).post(`${prefix}/builder/jobs`),
    ).expect(201);
    await heartbeat(server, token);
    const progress = (body: Record<string, unknown>) =>
      runnerCall(
        request(server).post(
          `${prefix}/builder/runner/jobs/${job.id}/progress`,
        ),
        token,
      ).send(body);
    await progress({ stage: 'deployment' }).expect(200);
    clock += 5000;
    const { body } = await progress({
      stage: 'gradle',
      percent: 42.4,
      versionName: '2.1.0',
    }).expect(200);
    expect(body).toMatchObject({
      status: 'running',
      stage: 'gradle',
      percent: 42,
      versionName: '2.1.0',
      stages: {
        deployment: {
          startedAt: '2027-01-02T10:00:00.000Z',
          finishedAt: '2027-01-02T10:00:05.000Z',
        },
        gradle: { startedAt: '2027-01-02T10:00:05.000Z', finishedAt: null },
      },
    });
    expect((await progress({ stage: 'sign' })).body.percent).toBeNull();
    const changed = await progress({
      stage: 'sign',
      revision: 'c'.repeat(40),
    }).expect(409);
    expect(changed.body.error.code).toBe('ANDROID_BUILD_REVISION_CHANGED');
  });

  it('da por fallido un trabajo sin latidos', async () => {
    const server = app();
    const { token } = await paired(server);
    const { body: first } = await asAdmin(
      request(server).post(`${prefix}/builder/jobs`),
    ).expect(201);
    await heartbeat(server, token).expect(200);
    clock += staleJobMs - 1000;
    await heartbeat(server, token, { activeJobId: first.id }).expect(200);
    clock += staleJobMs - 1000;
    expect((await status(server)).job?.id).toBe(first.id);
    clock += 2000;
    const after = await status(server);
    expect(after.job).toBeNull();
    expect(after.history[0]).toMatchObject({ id: first.id, status: 'failed' });
    const late = await heartbeat(server, token, { activeJobId: first.id });
    expect(late.body.activeJobStatus).toBe('failed');
  });

  it('cancela, avisa al equipo y permite reintentar', async () => {
    const server = app();
    const { token } = await paired(server);
    const { body: job } = await asAdmin(
      request(server).post(`${prefix}/builder/jobs`),
    ).expect(201);
    await heartbeat(server, token).expect(200);
    await asWebAdmin(
      request(server).post(`${prefix}/builder/jobs/${job.id}/cancel`),
    ).expect(200);
    const { body } = await heartbeat(server, token, { activeJobId: job.id });
    expect(body.activeJobStatus).toBe('cancelled');
    await runnerCall(
      request(server).post(`${prefix}/builder/runner/jobs/${job.id}/progress`),
      token,
    )
      .send({ stage: 'web' })
      .expect(409);
    await asWebAdmin(
      request(server).post(`${prefix}/builder/jobs/${job.id}/cancel`),
    ).expect(409);
    const { body: retry } = await asAdmin(
      request(server).post(`${prefix}/builder/jobs`),
    ).expect(201);
    expect(retry.id).not.toBe(job.id);
  });

  it('guarda el final del registro saneado', async () => {
    const server = app();
    const { token } = await paired(server);
    const { body: job } = await asAdmin(
      request(server).post(`${prefix}/builder/jobs`),
    ).expect(201);
    await heartbeat(server, token);
    await asAdmin(
      request(server).get(`${prefix}/builder/jobs/${job.id}/log`),
    ).expect(404);
    await runnerCall(
      request(server).put(`${prefix}/builder/runner/jobs/${job.id}/log`),
      token,
    )
      .set('Content-Type', 'text/plain')
      .send(
        `> Task :app:assembleRelease\nKEYSTORE_PASSWORD=hunter2hunter\nAuthorization: Bearer ${token}\n`,
      )
      .expect(204);
    const { text } = await asAdmin(
      request(server).get(`${prefix}/builder/jobs/${job.id}/log`),
    ).expect(200);
    expect(text).toContain('> Task :app:assembleRelease');
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain(token);
    expect((await status(server)).job.logAvailable).toBe(true);
    const long = sanitizeBuildLog(`${'x'.repeat(100)}\n`.repeat(2000));
    expect(Buffer.byteLength(long)).toBeLessThanOrEqual(64 * 1024);
    expect(long.startsWith('[… registro recortado …]\n')).toBe(true);
  });
});

describe('resultado del equipo de compilación', () => {
  async function running(server: express.Express) {
    const { token } = await paired(server);
    await asAdmin(request(server).post(`${prefix}/builder/jobs`)).expect(201);
    const { body } = await heartbeat(server, token);
    await runnerCall(
      request(server).post(
        `${prefix}/builder/runner/jobs/${body.job.jobId}/progress`,
      ),
      token,
    )
      .send({ stage: 'source', revision, notice: 'Firma creada' })
      .expect(200);
    return { token, id: body.job.jobId as string };
  }
  const upload = (
    server: express.Express,
    token: string,
    id: string,
    data: Buffer,
    manifest: Record<string, unknown>,
  ) =>
    runnerCall(
      request(server).post(`${prefix}/builder/runner/jobs/${id}/result`),
      token,
    )
      .attach('manifest', Buffer.from(JSON.stringify(manifest)), 'release.json')
      .attach('apk', data, 'photos.apk');

  it('publica el versionCode asignado y fija la firma', async () => {
    const server = app();
    const { token, id } = await running(server);
    const response = await upload(server, token, id, apk(1), {
      gitRevision: revision,
      releaseNotes: ['Mejoras'],
    }).expect(201);
    expect(response.body.manifest).toMatchObject({
      versionCode: 1,
      applicationId: appId,
      validation: { source: 'builder' },
    });
    expect(response.body.job).toMatchObject({
      status: 'published',
      notice: 'Firma creada',
      percent: 100,
      versionName: '1.0.1',
    });
    expect(response.body.job.stages.publish.finishedAt).not.toBeNull();
    expect(memory.identity()).toMatchObject({
      signerSha256: signer.sha256,
      lockedAt: new Date(clock),
    });
  });

  it('conserva la versión publicada cuando el APK no supera la verificación', async () => {
    const server = app();
    await releases.publish(await write('five.apk', apk(5)));
    const { token, id } = await running(server);
    expect(memory.jobs.get(id)?.versionCode).toBe(6);
    const rejected = await upload(server, token, id, apk(7), {
      gitRevision: revision,
    }).expect(422);
    expect(rejected.body.error.code).toBe('ANDROID_APK_REJECTED');
    expect(memory.jobs.get(id)).toMatchObject({
      status: 'failed',
      stage: 'publish',
    });
    expect((await releases.current())?.versionCode).toBe(5);
    expect(await fs.readdir(join(workspace, 'releases', '.staging'))).toEqual(
      [],
    );
  });

  it('rechaza un APK de otra revisión', async () => {
    const server = app();
    const { token, id } = await running(server);
    await upload(server, token, id, apk(1), {
      gitRevision: 'c'.repeat(40),
    }).expect(422);
    expect(await releases.current()).toBeUndefined();
    expect(memory.jobs.get(id)?.status).toBe('failed');
  });
});

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { builderClient } from './lib/android-builder/client.mjs';
import {
  addInstance,
  emptyBuilderConfig,
  instanceUrl,
} from './lib/android-builder/config.mjs';
import {
  checkBuildConfig,
  ciVerdict,
  githubClient,
  parseArgs,
  resolveRevision,
  safeError,
  serverStageFor,
  signingAction,
} from './lib/android-builder/pipeline.mjs';

const sha = (char) => char.repeat(40);
const ci = (status, conclusion, run_number = 1) => ({
  path: '.github/workflows/ci.yml',
  status,
  conclusion,
  run_number,
  run_attempt: 1,
});

/** GitHub API double: routes are `path -> body`; anything else is a 404. */
function fakeGitHub(routes) {
  const calls = [];
  const fetch = async (url) => {
    const path = url.replace(
      'https://api.github.com/repos/julidiossa20/photos',
      '',
    );
    calls.push(path);
    const body = routes[path];
    return new Response(body === undefined ? '{}' : JSON.stringify(body), {
      status: body === undefined ? 404 : 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { github: githubClient({ fetch }), calls };
}

describe('revisión aprobada', () => {
  it('decide por la última ejecución de cada flujo requerido', () => {
    expect(ciVerdict([ci('completed', 'success')])).toBe('success');
    expect(
      ciVerdict([ci('completed', 'failure', 1), ci('completed', 'success', 2)]),
    ).toBe('success');
    expect(
      ciVerdict([ci('completed', 'success', 1), ci('completed', 'failure', 2)]),
    ).toBe('failure');
    expect(ciVerdict([ci('in_progress', null)])).toBe('pending');
    expect(
      ciVerdict([
        {
          ...ci('completed', 'success'),
          path: '.github/workflows/android.yml',
        },
      ]),
    ).toBe('missing');
  });

  it('elige el último commit de la rama con CI superado si no se conoce la revisión', async () => {
    const { github } = fakeGitHub({
      '/commits?sha=develop&per_page=20': [
        { sha: sha('c') },
        { sha: sha('b') },
        { sha: sha('a') },
      ],
      [`/actions/runs?head_sha=${sha('c')}&per_page=100`]: {
        workflow_runs: [ci('in_progress', null)],
      },
      [`/actions/runs?head_sha=${sha('b')}&per_page=100`]: {
        workflow_runs: [ci('completed', 'success')],
      },
    });
    expect(
      await resolveRevision(github, { branch: 'develop', revision: null }),
    ).toEqual({
      branch: 'develop',
      revision: sha('b'),
      deployed: false,
    });
  });

  it('usa la rama por defecto y exige que la revisión desplegada pertenezca a la rama y pase CI', async () => {
    const routes = {
      '': { default_branch: 'main' },
      [`/compare/${sha('d')}...main`]: { status: 'ahead' },
      [`/actions/runs?head_sha=${sha('d')}&per_page=100`]: {
        workflow_runs: [ci('completed', 'success')],
      },
    };
    const { github } = fakeGitHub(routes);
    expect(
      await resolveRevision(github, { branch: null, revision: sha('d') }),
    ).toMatchObject({
      branch: 'main',
      revision: sha('d'),
      deployed: true,
    });

    routes[`/compare/${sha('d')}...main`] = { status: 'diverged' };
    await expect(
      resolveRevision(github, { branch: 'main', revision: sha('d') }),
    ).rejects.toThrow(/no pertenece a la rama main/);
    routes[`/compare/${sha('d')}...main`] = { status: 'identical' };
    routes[`/actions/runs?head_sha=${sha('d')}&per_page=100`] = {
      workflow_runs: [ci('completed', 'failure')],
    };
    await expect(
      resolveRevision(github, { branch: 'main', revision: sha('d') }),
    ).rejects.toMatchObject({
      stage: 'source',
      message: expect.stringMatching(/falló la comprobación/),
    });
  });

  it('explica el límite de GitHub sin autenticar', async () => {
    const github = githubClient({
      fetch: async () =>
        new Response('{}', {
          status: 403,
          headers: { 'x-ratelimit-remaining': '0' },
        }),
    });
    await expect(github.defaultBranch()).rejects.toThrow(/GITHUB_TOKEN/);
  });
});

describe('identidad de la instancia', () => {
  const instance = {
    url: 'https://photos.example.test',
    instanceId: 'f7c8c1c3-6d1c-4f7e-9b7f-0f7b9a1d2c3e',
    applicationId: 'dev.julidiossa.photos.iabcdefgh',
  };
  const config = {
    origin: 'https://photos.example.test',
    instanceId: instance.instanceId,
    applicationId: instance.applicationId,
    versionCode: 3,
  };

  it('acepta solo la identidad y el origen emparejados', () => {
    expect(checkBuildConfig(config, instance)).toBe(config);
    expect(() =>
      checkBuildConfig({ ...config, applicationId: 'dev.other.app' }, instance),
    ).toThrow(/identidad Android/);
    expect(() =>
      checkBuildConfig(
        { ...config, origin: 'https://evil.example.test' },
        instance,
      ),
    ).toThrow(/emparejado con https:\/\/photos\.example\.test/);
    expect(() =>
      checkBuildConfig(
        { ...config, origin: 'http://photos.example.test' },
        instance,
      ),
    ).toThrow(/https/);
    expect(() =>
      checkBuildConfig({ ...config, versionCode: 0 }, instance),
    ).toThrow(/versionCode/);
  });

  it('impide que dos instancias compartan paquete', () => {
    const { config: paired } = addInstance(emptyBuilderConfig(), {
      ...instance,
      token: 't',
    });
    expect(() =>
      addInstance(paired, {
        ...instance,
        url: 'https://otra.example.test',
        instanceId: 'a7c8c1c3-6d1c-4f7e-9b7f-0f7b9a1d2c3e',
      }),
    ).toThrow(/no pueden compartir/);
    const replaced = addInstance(paired, {
      ...instance,
      applicationId: 'dev.julidiossa.photos.inew23456',
    });
    expect(replaced.config.instances).toHaveLength(1);
    expect(replaced.warning).toMatch(
      /ahora dev\.julidiossa\.photos\.inew23456/,
    );
    expect(instanceUrl('https://Photos.Example.test/ruta')).toBe(
      'https://photos.example.test',
    );
    expect(() => instanceUrl('http://photos.example.test')).toThrow(/https/);
  });
});

describe('utilidades del asistente', () => {
  it('crea la firma solo para una identidad sin publicar y nunca la reemplaza', () => {
    const key = { exists: true, ready: true, signerSha256: 'AB'.repeat(32) };
    expect(signingAction({ exists: false, ready: false }, null)).toBe('create');
    expect(signingAction(key, null)).toBe('use');
    expect(signingAction(key, 'ab'.repeat(32))).toBe('use');
    expect(
      signingAction({ exists: false, ready: false }, 'ab'.repeat(32)),
    ).toBe('restore');
    expect(signingAction(key, 'cd'.repeat(32))).toBe('restore');
    expect(signingAction({ exists: true, ready: false }, null)).toBe('restore');
  });
  it('traduce las etapas de compilación a las del servidor', () => {
    expect(
      ['web', 'capacitor', 'gradle', 'sign', 'version'].map(serverStageFor),
    ).toEqual(['web', 'capacitor', 'gradle', 'sign', 'gradle']);
  });

  it('no deja credenciales en los errores', () => {
    const token = `pbr_${'x'.repeat(43)}`;
    expect(
      safeError(
        new Error(`fallo con ${token} y ghp_${'a'.repeat(36)}\n en línea`),
        ['clave1234'],
      ),
    ).toBe('fallo con pbr_*** y ghp_*** en línea');
    expect(safeError(new Error('clave1234 usada'), ['clave1234'])).toBe(
      '*** usada',
    );
  });

  it('lee órdenes y opciones', () => {
    expect(
      parseArgs(
        [
          'pair',
          'https://x.test',
          'ABCD-EFGH',
          '--name=Mi PC',
          '--accept-sdk-licenses',
        ],
        ['accept-sdk-licenses'],
      ),
    ).toEqual({
      command: 'pair',
      positionals: ['https://x.test', 'ABCD-EFGH'],
      flags: { name: 'Mi PC', 'accept-sdk-licenses': true },
    });
  });
});

describe('cliente del servidor', () => {
  let directory;
  let server;
  afterEach(() => {
    server?.close();
    if (directory) rmSync(directory, { recursive: true, force: true });
  });

  it('sube el APK y su manifiesto en multipart con el token del equipo', async () => {
    directory = mkdtempSync(join(tmpdir(), 'photos-builder-client-'));
    writeFileSync(join(directory, 'app.apk'), Buffer.alloc(300_000, 7));
    writeFileSync(join(directory, 'release.json'), '{"versionCode":3}');
    let received;
    server = createServer((request, response) => {
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        received = {
          headers: request.headers,
          url: request.url,
          body: Buffer.concat(chunks),
        };
        response.writeHead(201, { 'content-type': 'application/json' });
        response.end('{"manifest":{"versionCode":3}}');
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const token = `pbr_${'y'.repeat(43)}`;
    const percents = [];
    const client = builderClient({
      url: `http://127.0.0.1:${server.address().port}`,
      token,
    });
    const result = await client.result(
      'job-1',
      {
        apk: join(directory, 'app.apk'),
        manifest: join(directory, 'release.json'),
      },
      { onPercent: (value) => percents.push(value) },
    );
    expect(result).toEqual({ manifest: { versionCode: 3 } });
    expect(received.url).toBe(
      '/api/v1/android/builder/runner/jobs/job-1/result',
    );
    expect(received.headers.authorization).toBe(`Bearer ${token}`);
    expect(Number(received.headers['content-length'])).toBe(
      received.body.length,
    );
    const body = received.body.toString('latin1');
    expect(body).toContain('name="manifest"; filename="release.json"');
    expect(body).toContain('{"versionCode":3}');
    expect(body).toContain('name="apk"; filename="app.apk"');
    expect(percents.at(-1)).toBe(100);
  });
});

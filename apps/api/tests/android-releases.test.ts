import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  androidReleases,
  androidReleasesDirectory,
  releasePolicy,
} from '../src/modules/android/releases.js';
import {
  type ApkFixture,
  apkFixture,
  createSigner,
  sha256,
} from './fixtures/apk.js';

let workspace: string;
let directory: string;
let counter = 0;

const signer = createSigner('ec');
const apk = (versionCode: number, input: ApkFixture = {}) =>
  apkFixture({
    signer,
    ...input,
    manifest: {
      versionCode,
      versionName: `1.0.${versionCode}`,
      ...input.manifest,
    },
  });

async function source(data: Buffer) {
  counter += 1;
  const path = join(workspace, `${counter}.apk`);
  await fs.writeFile(path, data);
  return path;
}

const statuses = (checks: { id: string; status: string }[]) =>
  Object.fromEntries(checks.map(({ id, status }) => [id, status]));

beforeEach(async () => {
  workspace = await fs.mkdtemp(
    join(await fs.realpath(tmpdir()), 'photos-android-'),
  );
  directory = join(workspace, 'releases');
});

afterEach(async () => {
  await fs.rm(workspace, { recursive: true, force: true });
});

describe('versiones de Android', () => {
  it('publica tras verificar, conserva la anterior y retira las antiguas', async () => {
    const releases = androidReleases(directory);
    expect(await releases.current()).toBeUndefined();
    const first = apk(1);
    const published = await releases.publish(await source(first), {
      releaseNotes: ['Mejoras'],
      minSupportedVersionCode: 1,
    });
    expect(published).toMatchObject({
      applicationId: 'dev.julidiossa.photos',
      versionCode: 1,
      versionName: '1.0.1',
      minAndroidSdk: 24,
      releaseNotes: ['Mejoras'],
      sizeBytes: first.length,
      sha256: sha256(first),
      signerSha256: signer.sha256,
      downloadUrl: '/api/v1/android/release/apk',
      validation: {
        schemes: ['v2', 'v3'],
        signerTrust: 'first',
        targetSdkVersion: 35,
      },
    });
    const second = await releases.publish(await source(apk(2)));
    expect(second.validation?.signerTrust).toBe('previous');
    await releases.publish(await source(apk(3)));
    expect(await releases.list()).toMatchObject({
      current: { versionCode: 3 },
      previous: { versionCode: 2 },
    });
    expect((await fs.readdir(directory)).sort()).toEqual([
      '.staging',
      '2.apk',
      '3.apk',
      'index.json',
    ]);
    expect(await fs.readdir(join(directory, '.staging'))).toEqual([]);
    expect(await releases.retirePrevious()).toBe(true);
    expect(await fs.readdir(directory)).not.toContain('2.apk');
    expect(await releases.retirePrevious()).toBe(false);
  });

  it('verifica sin publicar y completa los datos con el APK', async () => {
    const releases = androidReleases(directory);
    const data = apk(1_002_003);
    const result = await releases.verify(await source(data), {
      applicationId: 'dev.julidiossa.photos',
      versionName: '1.0.1002003',
      versionCode: 1_002_003,
      minSupportedVersionCode: 1_000_000,
      minAndroidSdk: 24,
      releaseNotes: ['Nueva'],
      gitRevision: 'abcdef1',
      signerSha256: signer.sha256.toUpperCase(),
      sha256: sha256(data),
      sizeBytes: data.length,
    });
    expect(result.ok).toBe(true);
    expect(statuses(result.checks)).toEqual({
      size: 'ok',
      archive: 'ok',
      signature: 'ok',
      certificate: 'ok',
      signer: 'warning',
      package: 'ok',
      build: 'ok',
      version: 'ok',
      sdk: 'ok',
      compatibility: 'ok',
      manifest: 'ok',
    });
    expect(result.fields).toMatchObject({
      versionCode: 1_002_003,
      minSupportedVersionCode: 1_000_000,
      gitRevision: 'abcdef1',
      signerSha256: signer.sha256,
    });
    expect(await releases.current()).toBeUndefined();
  });

  it.each<[string, ApkFixture, string]>([
    ['solo firma v1', { schemes: [], v1: true }, 'signature'],
    ['sin firma', { schemes: [] }, 'signature'],
    ['contenido alterado', { tamper: true }, 'signature'],
    [
      'certificado de depuración',
      { signer: createSigner('ec', 'Android Debug') },
      'certificate',
    ],
    [
      'otro paquete',
      { manifest: { packageName: 'com.example.app' } },
      'package',
    ],
    ['depurable', { manifest: { debuggable: true } }, 'build'],
    ['marca de pruebas', { manifest: { testOnly: true } }, 'build'],
  ])('rechaza %s', async (_name, input, failed) => {
    const releases = androidReleases(directory);
    const result = await releases.verify(await source(apk(1, input)));
    expect(result.ok).toBe(false);
    expect(statuses(result.checks)[failed]).toBe('error');
    await expect(
      releases.publish(await source(apk(1, input))),
    ).rejects.toMatchObject({
      status: 422,
      code: 'ANDROID_APK_REJECTED',
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ['checks', failed] }),
      ]),
    });
    expect(await releases.current()).toBeUndefined();
  });

  it('exige una versión mayor, el mismo firmante y un manifiesto coherente', async () => {
    const releases = androidReleases(directory);
    await releases.publish(await source(apk(5)));
    const stale = await releases.verify(await source(apk(5)));
    expect(statuses(stale.checks).version).toBe('error');
    const other = await releases.verify(
      await source(apk(6, { signer: createSigner('ec') })),
    );
    expect(statuses(other.checks).signer).toBe('error');
    const mismatch = await releases.verify(await source(apk(6)), {
      sha256: '0'.repeat(64),
      versionName: '9.9.9',
    });
    expect(mismatch.checks.find(({ id }) => id === 'manifest')).toMatchObject({
      status: 'error',
      message: expect.stringMatching(/versionName, sha256/),
    });
    const sdk = await releases.verify(
      await source(apk(6, { manifest: { minSdkVersion: 28 } })),
      { minAndroidSdk: 26 },
    );
    expect(statuses(sdk.checks).sdk).toBe('error');
    const compatibility = await releases.verify(await source(apk(6)), {
      minSupportedVersionCode: 7,
    });
    expect(statuses(compatibility.checks).compatibility).toBe('error');
    const unreadable = await releases.verify(
      await source(Buffer.from('no es un APK')),
    );
    expect(unreadable).toMatchObject({ ok: false });
    expect(statuses(unreadable.checks).archive).toBe('error');
    expect((await releases.current())?.versionCode).toBe(5);
    expect((await fs.readdir(directory)).sort()).toEqual([
      '.staging',
      '5.apk',
      'index.json',
    ]);
  });

  it('usa la lista de firmantes permitidos cuando está configurada', async () => {
    const releases = androidReleases(
      directory,
      releasePolicy({ ANDROID_SIGNER_SHA256: [signer.sha256] }),
    );
    const allowed = await releases.publish(await source(apk(1)));
    expect(allowed.validation?.signerTrust).toBe('allow-list');
    const other = await releases.verify(
      await source(apk(2, { signer: createSigner('ec') })),
    );
    expect(statuses(other.checks).signer).toBe('error');
    const custom = androidReleases(
      join(workspace, 'custom'),
      releasePolicy({ ANDROID_APP_ID: 'com.example.app' }),
    );
    const result = await custom.verify(await source(apk(1)));
    expect(statuses(result.checks).package).toBe('error');
  });

  it('aplica la identidad de la instancia y el código asignado al trabajo', async () => {
    const identity = {
      applicationId: 'dev.julidiossa.photos',
      signerSha256: null as string | null,
    };
    const store = {
      read: async () => ({ ...identity }),
      recordSigner: async (value: string) => {
        identity.signerSha256 = value;
      },
    };
    const releases = androidReleases(
      directory,
      releasePolicy({ ANDROID_APP_ID: 'com.example.ignored' }, store),
    );
    await expect(
      releases.publish(await source(apk(3)), {}, false, 'builder', {
        versionCode: 2,
      }),
    ).rejects.toMatchObject({ code: 'ANDROID_APK_REJECTED' });
    expect(identity.signerSha256).toBeNull();
    const first = await releases.publish(
      await source(apk(2)),
      { versionCode: 2 },
      false,
      'builder',
      { versionCode: 2 },
    );
    expect(first.validation).toMatchObject({
      signerTrust: 'first',
      source: 'builder',
    });
    expect(identity.signerSha256).toBe(signer.sha256);
    await fs.rm(join(directory, 'index.json'));
    const stranger = await releases.verify(
      await source(apk(4, { signer: createSigner('ec') })),
    );
    expect(statuses(stranger.checks).signer).toBe('error');
    identity.applicationId = 'dev.julidiossa.photos.iabcdefgh';
    const wrongPackage = await releases.verify(await source(apk(5)));
    expect(statuses(wrongPackage.checks)).toMatchObject({
      package: 'error',
      signer: 'ok',
    });
  });

  it('limpia subidas interrumpidas y APK sin referencia', async () => {
    const releases = androidReleases(directory);
    await releases.publish(await source(apk(1)));
    const staging = await releases.prepareUpload();
    await fs.writeFile(join(staging, 'old.part'), 'x');
    await fs.writeFile(join(staging, 'new.part'), 'x');
    const past = new Date(Date.now() - 7 * 60 * 60 * 1000);
    await fs.utimes(join(staging, 'old.part'), past, past);
    await fs.writeFile(join(directory, '9.apk'), 'x');
    expect(await releases.cleanup()).toEqual({ removed: 2 });
    expect(await fs.readdir(staging)).toEqual(['new.part']);
    expect((await fs.readdir(directory)).sort()).toEqual([
      '.staging',
      '1.apk',
      'index.json',
    ]);
  });

  it('guarda las versiones fuera de la biblioteca en producción', () => {
    expect(
      androidReleasesDirectory({
        MEDIA_ROOT: '/var/lib/photos/media',
        NODE_ENV: 'production',
      }),
    ).toBeUndefined();
    expect(
      androidReleasesDirectory({
        MEDIA_ROOT: '/media',
        NODE_ENV: 'development',
      }),
    ).toBe(join('/media', 'android-releases'));
    expect(
      androidReleasesDirectory({
        ANDROID_RELEASES_DIR: '/var/lib/photos/android-releases',
        NODE_ENV: 'production',
      }),
    ).toBe('/var/lib/photos/android-releases');
  });
});

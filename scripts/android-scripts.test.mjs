import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { androidReleaseFieldsSchema } from '../packages/shared/src/android.ts';
import {
  exportBundle,
  parseBundle,
  validateConfig,
} from './android-config.mjs';
import { caPem, serverPem } from './android-test-certs.mjs';
import {
  backupPayload,
  decryptBackup,
  encryptBackup,
  generatePassword,
  keystoreExists,
  keystorePaths,
  listKeystores,
  readKeystore,
  restoreKeys,
  signingEnvText,
} from './lib/android-keystores.mjs';
import {
  checkReleaseApk,
  dockerReleaseArgs,
  extractReleaseNotes,
  LogTail,
  normalizeBuildConfig,
  packageRelease,
  releaseNotesPath,
  releaseStageFromLine,
  sanitizeLogLine,
} from './lib/android-release.mjs';

const now = new Date('2030-01-01T00:00:00Z');
const signer = 'ab'.repeat(32);
const apksignerText = [
  'Verifies',
  'Verified using v1 scheme (JAR signing): false',
  'Verified using v2 scheme (APK Signature Scheme v2): true',
  'Verified using v3 scheme (APK Signature Scheme v3): true',
  'Number of signers: 1',
  'Signer #1 certificate DN: CN=Photos',
  `Signer #1 certificate SHA-256 digest: ${signer}`,
].join('\n');
const badgingText = [
  "package: name='dev.julidiossa.photos' versionCode='1002003' versionName='1.2.3' platformBuildVersionName='16'",
  "application-label:'Fotos casa'",
  "minSdkVersion:'24'",
  "targetSdkVersion:'36'",
].join('\n');
const expected = {
  applicationId: 'dev.julidiossa.photos',
  versionName: '1.2.3',
  versionCode: 1_002_003,
};

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'photos-android-'));
  dirs.push(dir);
  return dir;
}

function fakeKeystore(env, applicationId, password) {
  const paths = keystorePaths(applicationId, { env });
  mkdirSync(paths.dir, { recursive: true });
  writeFileSync(paths.keystoreFile, `p12-${applicationId}`);
  writeFileSync(
    paths.configFile,
    signingEnvText({
      applicationId,
      password,
      alias: 'photos',
      signerSha256: signer,
    }),
  );
}

describe('signing keys per applicationId', () => {
  it('writes key files that parseEnv reads literally and rejects quotes', () => {
    const password = generatePassword();
    expect(password).toMatch(/^[\w-]{43}$/);
    expect(
      parseEnv(
        signingEnvText({
          applicationId: 'dev.julidiossa.photos',
          password,
          alias: 'photos',
          signerSha256: signer,
        }),
      ),
    ).toEqual({
      ANDROID_APP_ID: 'dev.julidiossa.photos',
      ANDROID_KEYSTORE_PASSWORD: password,
      ANDROID_KEY_ALIAS: 'photos',
      ANDROID_KEYSTORE_SIGNER_SHA256: signer,
    });
    expect(() =>
      signingEnvText({
        applicationId: 'a.b',
        password: "a'b",
        alias: 'photos',
      }),
    ).toThrow();
  });

  it('keeps one key per identity and refuses unsafe identifiers', () => {
    const env = { ANDROID_SIGNING_DIR: tempDir() };
    expect(keystoreExists('dev.julidiossa.photos', env)).toBe(false);
    expect(() => keystorePaths('../evil', { env })).toThrow(/applicationId/);
    expect(() => keystorePaths('Dev.Photos', { env })).toThrow();
    fakeKeystore(env, 'dev.julidiossa.photos', 'pass-one');
    fakeKeystore(env, 'dev.julidiossa.photos.casa', 'pass-two');
    expect(keystoreExists('dev.julidiossa.photos', env)).toBe(true);
    const key = readKeystore('dev.julidiossa.photos.casa', { env });
    expect(key).toMatchObject({
      ready: true,
      keyAlias: 'photos',
      keystorePassword: 'pass-two',
      keyPassword: 'pass-two',
      signerSha256: signer,
    });
    expect(
      listKeystores({ env })
        .map((k) => k.applicationId)
        .sort(),
    ).toEqual(['dev.julidiossa.photos', 'dev.julidiossa.photos.casa']);
  });

  it('encrypts the recovery backup and restores only missing identities', () => {
    const params = { N: 1024, r: 8, p: 1 };
    const source = { ANDROID_SIGNING_DIR: tempDir() };
    fakeKeystore(source, 'dev.julidiossa.photos', 'pass-one');
    fakeKeystore(source, 'dev.julidiossa.photos.casa', 'pass-two');
    const backup = encryptBackup(
      backupPayload(listKeystores({ env: source })),
      'una frase larga de prueba',
      params,
    );
    expect(JSON.stringify(backup)).not.toMatch(/pass-one|pass-two/);
    expect(() => decryptBackup(backup, 'otra frase larga de prueba')).toThrow();
    expect(() => encryptBackup({}, 'corta', params)).toThrow(/16/);
    const target = { ANDROID_SIGNING_DIR: tempDir() };
    fakeKeystore(target, 'dev.julidiossa.photos', 'kept');
    const payload = decryptBackup(backup, 'una frase larga de prueba');
    expect(restoreKeys(payload, { env: target })).toEqual({
      restored: ['dev.julidiossa.photos.casa'],
      skipped: ['dev.julidiossa.photos'],
    });
    expect(
      readKeystore('dev.julidiossa.photos', { env: target }).keystorePassword,
    ).toBe('kept');
    const restored = readKeystore('dev.julidiossa.photos.casa', {
      env: target,
    });
    expect(restored.keystorePassword).toBe('pass-two');
    expect(readFileSync(restored.keystoreFile, 'utf8')).toBe(
      'p12-dev.julidiossa.photos.casa',
    );
    expect(() => restoreKeys({ keystoreBase64: 'x' }, { env: target })).toThrow(
      /formato anterior/,
    );
  });
});
describe('domain and CA config', () => {
  it('validates the origin, the CA and the optional server certificate', () => {
    const result = validateConfig({
      apiOrigin: 'https://photos.home.arpa',
      trustedDomains: 'photos.home.arpa, media.home.arpa',
      caPem,
      serverPem,
      now,
    });
    expect(result.trustedDomains).toEqual(['media.home.arpa']);
    expect(result.server.issuer).toContain('Test Domains CA');
    const bundle = parseBundle(
      JSON.parse(JSON.stringify(exportBundle(result))),
    );
    expect(bundle).toMatchObject({
      apiOrigin: 'https://photos.home.arpa',
      caPem: result.ca.pem,
    });
    expect(bundle).not.toHaveProperty('server');
  });

  it('refuses a CA for an IP origin and a server check without CA', () => {
    expect(() =>
      validateConfig({ apiOrigin: 'https://192.168.1.10', caPem, now }),
    ).toThrow(/IP/);
    expect(
      validateConfig({ apiOrigin: 'https://192.168.1.10', now }).apiOrigin,
    ).toBe('https://192.168.1.10');
    expect(() =>
      validateConfig({ apiOrigin: 'https://photos.home.arpa', serverPem, now }),
    ).toThrow(/CA/);
    expect(() => parseBundle({ format: 'otro' })).toThrow();
  });
});

describe('release', () => {
  it('extracts the notes of the version section, or none', () => {
    const markdown =
      '# Notas\n\n## 1.2.3 - 2030-01-01\n\n- Uno\n- Dos\n\n## 1.2.2\n\n- Antiguo\n';
    expect(extractReleaseNotes(markdown, '1.2.3')).toEqual(['Uno', 'Dos']);
    expect(extractReleaseNotes(markdown, '1.2.4')).toEqual([]);
  });

  it('has notes for the current package version', () => {
    const { version } = JSON.parse(
      readFileSync(
        new URL('../apps/web/package.json', import.meta.url),
        'utf8',
      ),
    );
    expect(
      extractReleaseNotes(readFileSync(releaseNotesPath(), 'utf8'), version)
        .length,
    ).toBeGreaterThan(0);
  });

  it('checks signature scheme, signer, identity, name and debuggable flag', () => {
    expect(
      checkReleaseApk({
        apksignerText,
        badgingText,
        expected: { ...expected, signerSha256: signer },
      }),
    ).toEqual({
      signerSha256: signer,
      minSdk: '24',
    });
    const fail = (changes) => () =>
      checkReleaseApk({ apksignerText, badgingText, expected, ...changes });
    expect(
      fail({ apksignerText: apksignerText.replaceAll(': true', ': false') }),
    ).toThrow(/v2 o v3/);
    expect(
      fail({
        apksignerText: `${apksignerText}\nSigner #2 certificate SHA-256 digest: ${signer}`,
      }),
    ).toThrow(/un firmante/);
    expect(
      fail({ expected: { ...expected, signerSha256: 'cd'.repeat(32) } }),
    ).toThrow(/otra clave/);
    expect(
      fail({ expected: { ...expected, applicationId: 'dev.other' } }),
    ).toThrow(/applicationId/);
    expect(fail({ expected: { ...expected, versionCode: 1 } })).toThrow(
      /versión/,
    );
    expect(fail({ expected: { ...expected, displayName: 'Photos' } })).toThrow(
      /nombre/,
    );
    expect(
      fail({ badgingText: `${badgingText}\napplication-debuggable` }),
    ).toThrow(/depurable/);
  });

  it('packages the APK with a manifest accepted by the publication contract', async () => {
    const dir = tempDir();
    const apk = join(dir, 'app-release.apk');
    writeFileSync(apk, 'apk-bytes');
    const release = {
      ...expected,
      displayName: 'Fotos casa',
      gitRevision: 'a'.repeat(40),
    };
    const outDir = join(dir, 'out');
    const { fields, paths } = await packageRelease({
      apk,
      apksignerText,
      badgingText,
      expected: release,
      notes: ['Uno'],
      outDir,
    });
    expect(fields).toMatchObject({
      applicationId: 'dev.julidiossa.photos',
      versionCode: 1_002_003,
      minSupportedVersionCode: 1,
      minAndroidSdk: 24,
      signerSha256: signer,
      sizeBytes: 9,
    });
    expect(androidReleaseFieldsSchema.safeParse(fields).success).toBe(true);
    expect(JSON.parse(readFileSync(paths.manifest, 'utf8'))).toEqual(fields);
    expect(readFileSync(paths.checksum, 'utf8')).toBe(
      `${fields.sha256}  photos-1.2.3-1002003.apk\n`,
    );
    expect(readFileSync(paths.notes, 'utf8')).toMatch(/^# Fotos casa 1\.2\.3/);
    await expect(
      packageRelease({
        apk,
        apksignerText,
        badgingText,
        expected: release,
        outDir,
      }),
    ).rejects.toThrow(/No se sobrescribe/);
  });

  it('validates a buildConfig against the source checkout', () => {
    const { version } = JSON.parse(
      readFileSync(
        new URL('../apps/web/package.json', import.meta.url),
        'utf8',
      ),
    );
    const base = {
      applicationId: 'dev.julidiossa.photos.casa',
      displayName: 'Fotos casa',
      origin: 'https://photos.home.arpa/',
      caPem,
      versionName: version,
      versionCode: 7,
      releaseNotes: ['Uno'],
    };
    const config = normalizeBuildConfig(base);
    expect(config).toMatchObject({
      applicationId: 'dev.julidiossa.photos.casa',
      displayName: 'Fotos casa',
      origin: 'https://photos.home.arpa',
      versionCode: 7,
      minSupportedVersionCode: 1,
      releaseNotes: ['Uno'],
    });
    expect(config.caPem).toContain('BEGIN CERTIFICATE');
    const fail = (changes) => () =>
      normalizeBuildConfig({ ...base, ...changes });
    expect(fail({ applicationId: 'Dev.Photos' })).toThrow(/applicationId/);
    expect(fail({ displayName: '<b>Fotos</b>' })).toThrow(/nombre/);
    expect(fail({ origin: 'http://photos.home.arpa' })).toThrow(/https/);
    expect(fail({ origin: 'https://192.168.1.10' })).toThrow(/IP/);
    expect(fail({ versionName: '0.0.1' })).toThrow(/package\.json/);
    expect(fail({ versionCode: 0 })).toThrow();
    expect(fail({ revision: 'zz' })).toThrow(/hexadecimal/);
    expect(
      normalizeBuildConfig({
        ...base,
        origin: 'https://192.168.1.10',
        caPem: null,
      }).caPem,
    ).toBeUndefined();
    // Each case reads git in the checkout: slow on Windows.
  }, 30_000);

  it('maps BuildKit output to the stages, only moving forward', () => {
    let stage = releaseStageFromLine('#5 [web 1/20] FROM node');
    expect(stage).toBe('web');
    stage = releaseStageFromLine(
      '#21 [web 18/20] RUN --mount=type=secret,id=android_trusted_ca,required=false : photos-stage=capacitor && npm run android:sync',
      stage,
    );
    expect(stage).toBe('capacitor');
    stage = releaseStageFromLine(
      "#30 [release 3/3] RUN set -eu; : photos-stage=gradle; ./gradlew assembleRelease; echo 'photos-stage=sign';",
      stage,
    );
    expect(stage).toBe('gradle');
    expect(
      releaseStageFromLine('#12 [web 9/20] RUN : photos-stage=web', stage),
    ).toBe('gradle');
    expect(
      releaseStageFromLine('#30 120.5 > Task :app:packageRelease', stage),
    ).toBe('sign');
    expect(releaseStageFromLine('#30 130.0 photos-stage=sign', stage)).toBe(
      'sign',
    );
  });

  it('sanitizes log lines and keeps a bounded tail', () => {
    expect(sanitizeLogLine('store s3cr3t-value used', ['s3cr3t-value'])).toBe(
      'store *** used',
    );
    expect(sanitizeLogLine('ANDROID_KEYSTORE_PASSWORD=abc123 next')).toBe(
      'ANDROID_KEYSTORE_PASSWORD=*** next',
    );
    expect(sanitizeLogLine('Authorization: Bearer abc.def')).not.toContain(
      'abc.def',
    );
    expect(sanitizeLogLine('fetch https://ana:clave@example.org/x')).toBe(
      'fetch https://***@example.org/x',
    );
    expect(sanitizeLogLine('-----BEGIN PRIVATE KEY-----')).not.toContain(
      'BEGIN',
    );
    const tail = new LogTail(20);
    for (const line of ['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis'])
      tail.push(line);
    expect(tail.text()).toBe('cuatro\ncinco\nseis');
  });

  it('passes only public values as docker build arguments', () => {
    const args = dockerReleaseArgs({
      config: {
        applicationId: 'dev.julidiossa.photos.casa',
        displayName: 'Fotos casa',
        origin: 'https://photos.home.arpa',
        trustedDomains: [],
        versionName: '1.2.3',
        versionCode: 7,
        revision: 'a'.repeat(40),
      },
      keystore: {
        keystoreFile: '/keys/dev.julidiossa.photos.casa.p12',
        keystorePassword: 'store-secret',
        keyPassword: 'key-secret',
        keyAlias: 'photos',
      },
      staging: '/out',
      caFile: '/inputs/trusted-ca.pem',
      hasKeyPassword: true,
    });
    const text = args.join(' ');
    expect(text).not.toMatch(/store-secret|key-secret/);
    expect(args).toContain(
      'id=android_keystore_password,env=PHOTOS_ANDROID_KEYSTORE_PASSWORD',
    );
    expect(args).toContain(
      'id=android_key_password,env=PHOTOS_ANDROID_KEY_PASSWORD',
    );
    expect(args).toContain('id=android_trusted_ca,src=/inputs/trusted-ca.pem');
    expect(args).toContain('ANDROID_APP_NAME=Fotos casa');
    expect(args).toContain('ANDROID_VERSION_CODE=7');
    expect(args).toContain('ANDROID_KEYSTORE_TYPE=pkcs12');
  });
});

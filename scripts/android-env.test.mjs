import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkReleaseTags,
  inspectCaPem,
  loadAndroidEnv,
  networkSecurityConfigXml,
  originFromDeployEnv,
  parseApiOrigin,
  prepareSecurityResources,
  readDomainConfig,
  resolveVersion,
  securityResDir,
  verifyServerCertificate,
  versionCodeFor,
} from './android-env.mjs';
import { caPem, otherCaPem, serverPem } from './android-test-certs.mjs';

const now = new Date('2030-01-01T00:00:00Z');
const dirs = [];
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'photos-android-env-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

describe('version', () => {
  it('derives versionCode from X.Y.Z', () => {
    expect(versionCodeFor('1.2.3')).toBe(1_002_003);
    expect(resolveVersion({ packageVersion: '2.10.0', release: true })).toEqual(
      {
        versionName: '2.10.0',
        versionCode: 2_010_000,
      },
    );
  });

  it('treats empty overrides as unset; a release keeps the name but accepts an assigned versionCode', () => {
    expect(
      resolveVersion({
        packageVersion: '1.0.0',
        env: { ANDROID_VERSION_NAME: '', ANDROID_VERSION_CODE: ' ' },
      }),
    ).toEqual({ versionName: '1.0.0', versionCode: 1_000_000 });
    expect(
      resolveVersion({
        packageVersion: '1.0.0',
        env: {
          ANDROID_VERSION_NAME: '1.1.0-beta.1',
          ANDROID_VERSION_CODE: '7',
        },
      }),
    ).toEqual({ versionName: '1.1.0-beta.1', versionCode: 7 });
    expect(() =>
      resolveVersion({
        packageVersion: '1.0.0',
        env: { ANDROID_VERSION_NAME: '1.1.0' },
        release: true,
      }),
    ).toThrow(/difiere/);
    expect(
      resolveVersion({
        packageVersion: '1.0.0',
        env: { ANDROID_VERSION_CODE: '5' },
        release: true,
      }),
    ).toEqual({ versionName: '1.0.0', versionCode: 5 });
    expect(() =>
      resolveVersion({
        packageVersion: '1.0.0',
        env: { ANDROID_VERSION_CODE: '0' },
        release: true,
      }),
    ).toThrow(/entero/);
  });

  it('rejects invalid and prerelease versions for a release', () => {
    expect(() =>
      resolveVersion({ packageVersion: '1.0', release: true }),
    ).toThrow(/X\.Y\.Z/);
    expect(() =>
      resolveVersion({ packageVersion: '1.1000.0', release: true }),
    ).toThrow(/X\.Y\.Z/);
    expect(() =>
      resolveVersion({ packageVersion: '0.0.0', release: true }),
    ).toThrow(/fuera/);
    expect(() =>
      resolveVersion({ packageVersion: '1.0.0-rc.1', release: true }),
    ).toThrow(/preliminar/);
  });

  it('requires android-v tags at HEAD to match the package version', () => {
    expect(() =>
      checkReleaseTags(['v9', 'android-v1.2.0'], '1.2.0'),
    ).not.toThrow();
    expect(() => checkReleaseTags(['android-v1.2.1'], '1.2.0')).toThrow(
      /no coincide/,
    );
    expect(() =>
      resolveVersion({
        packageVersion: '1.2.0',
        release: true,
        tags: ['android-v1.3.0'],
      }),
    ).toThrow();
  });
});

describe('origin', () => {
  it('accepts only an https origin without path or credentials', () => {
    expect(parseApiOrigin(' https://Photos.Home.Arpa ')).toBe(
      'https://photos.home.arpa',
    );
    expect(parseApiOrigin('https://photos.home.arpa:8443/')).toBe(
      'https://photos.home.arpa:8443',
    );
    for (const value of [
      'http://photos.home.arpa',
      'https://photos.home.arpa/app',
      'https://u:p@photos.home.arpa',
      '',
    ])
      expect(() => parseApiOrigin(value)).toThrow();
  });

  it('reads the first https origin from WEB_ORIGINS', () => {
    expect(
      originFromDeployEnv({
        WEB_ORIGINS: 'http://localhost:8080, https://photos.home.arpa',
      }),
    ).toBe('https://photos.home.arpa');
    expect(() =>
      originFromDeployEnv({ WEB_ORIGINS: 'http://photos.lan' }),
    ).toThrow(/https/);
  });
});

describe('private CA', () => {
  it('accepts a CA bundle and reports fingerprints', () => {
    const result = inspectCaPem(`${caPem}\n${otherCaPem}\n`, { now });
    expect(result.certificates).toHaveLength(2);
    expect(result.certificates[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(result.warnings).toEqual([]);
  });

  it('rejects private keys, non-CA certificates, extra data and expired CAs', () => {
    expect(() =>
      inspectCaPem(
        `${caPem}\n-----BEGIN PRIVATE KEY-----\nAA==\n-----END PRIVATE KEY-----`,
        { now },
      ),
    ).toThrow(/clave privada/);
    expect(() => inspectCaPem(serverPem, { now })).toThrow(/no es una CA/);
    expect(() => inspectCaPem(`${caPem}\nbasura`, { now })).toThrow(/además/);
    expect(() => inspectCaPem('', { now })).toThrow(/ningún certificado/);
    expect(() =>
      inspectCaPem(caPem, { now: new Date('2200-01-01T00:00:00Z') }),
    ).toThrow(/caducado/);
  });

  it('checks offline that the server certificate chains to the CA and matches the host', () => {
    expect(
      verifyServerCertificate({
        serverPem,
        caPem,
        host: 'photos.home.arpa',
        now,
      }).issuer,
    ).toContain('Test Domains CA');
    expect(() =>
      verifyServerCertificate({
        serverPem,
        caPem: otherCaPem,
        host: 'photos.home.arpa',
        now,
      }),
    ).toThrow(/no procede/);
    expect(() =>
      verifyServerCertificate({
        serverPem,
        caPem,
        host: 'otro.home.arpa',
        now,
      }),
    ).toThrow(/no es válido/);
  });
});

describe('network security config', () => {
  it('trusts only system CAs and forbids cleartext without a private CA', () => {
    const xml = networkSecurityConfigXml();
    expect(xml).toContain('<base-config cleartextTrafficPermitted="false">');
    expect(xml).not.toContain('domain-config');
    expect(xml).not.toContain('@raw/');
  });

  it('limits the private CA to the listed domains', () => {
    const xml = networkSecurityConfigXml({
      domains: ['photos.home.arpa', 'media.home.arpa'],
      withPrivateCa: true,
    });
    const [base, domain] = xml.split('<domain-config');
    expect(base).not.toContain('@raw/');
    expect(domain).toContain(
      '<domain includeSubdomains="false">photos.home.arpa</domain>',
    );
    expect(domain).toContain(
      '<domain includeSubdomains="false">media.home.arpa</domain>',
    );
    expect(domain).toContain('<certificates src="@raw/private_ca" />');
    expect(() => networkSecurityConfigXml({ withPrivateCa: true })).toThrow(
      /ANDROID_API_ORIGIN/,
    );
    expect(() =>
      networkSecurityConfigXml({
        domains: ['192.168.1.2'],
        withPrivateCa: true,
      }),
    ).toThrow(/IP/);
  });
});

describe('loadAndroidEnv', () => {
  function workspace() {
    const base = tempDir();
    const signing = join(base, 'signing');
    mkdirSync(join(base, '.android'), { recursive: true });
    mkdirSync(signing);
    // Keys of earlier versions are no longer read implicitly (debug builds never touch them).
    writeFileSync(join(signing, 'photos-release.p12'), 'keystore');
    writeFileSync(
      join(signing, 'signing.env'),
      "ANDROID_KEYSTORE_PASSWORD='store-secret'\n",
    );
    writeFileSync(join(base, '.android', 'trusted-ca.pem'), caPem);
    writeFileSync(
      join(base, '.android', 'config.json'),
      JSON.stringify({
        format: 'photos-android-config',
        version: 1,
        apiOrigin: 'https://photos.home.arpa',
        trustedDomains: ['media.home.arpa'],
        caFile: 'trusted-ca.pem',
      }),
    );
    return { base, signing };
  }

  it('applies defaults and the local config; empty variables do not disable them', () => {
    const { base, signing } = workspace();
    const env = loadAndroidEnv({
      base,
      env: {
        ANDROID_SIGNING_DIR: signing,
        ANDROID_APP_ID: '',
        ANDROID_KEY_ALIAS: '',
        ANDROID_KEY_PASSWORD: '',
      },
    });
    expect(env).toMatchObject({
      ANDROID_APP_ID: 'dev.julidiossa.photos',
      ANDROID_APP_NAME: 'Photos',
      ANDROID_KEY_ALIAS: 'photos',
      ANDROID_API_ORIGIN: 'https://photos.home.arpa',
      VITE_ANDROID_API_ORIGIN: 'https://photos.home.arpa',
      ANDROID_TRUSTED_DOMAINS: 'media.home.arpa',
      ANDROID_TRUSTED_CA_FILE: join(base, '.android', 'trusted-ca.pem'),
    });
    expect(env).not.toHaveProperty('ANDROID_KEYSTORE_FILE');
    expect(env).not.toHaveProperty('ANDROID_KEYSTORE_PASSWORD');
    expect(() =>
      loadAndroidEnv({ base, env: { ANDROID_APP_ID: 'dev.Photos' } }),
    ).toThrow(/applicationId/);
    expect(() =>
      loadAndroidEnv({ base, env: { ANDROID_APP_NAME: 'Fotos <casa>' } }),
    ).toThrow(/nombre/);
  });

  it('lets the process environment override the files', () => {
    const { base, signing } = workspace();
    const env = loadAndroidEnv({
      base,
      env: {
        ANDROID_SIGNING_DIR: signing,
        VITE_ANDROID_API_ORIGIN: 'https://other.home.arpa',
        ANDROID_KEY_PASSWORD: 'k',
      },
    });
    expect(env.ANDROID_API_ORIGIN).toBe('https://other.home.arpa');
    expect(env.VITE_ANDROID_API_ORIGIN).toBe('https://other.home.arpa');
    expect(env.ANDROID_KEY_PASSWORD).toBe('k');
  });

  it('reads the domain config from the signing folder outside the repo', () => {
    const { base, signing } = workspace();
    const repo = tempDir();
    writeFileSync(
      join(signing, 'config.json'),
      readFileSync(join(base, '.android', 'config.json')),
    );
    writeFileSync(join(signing, 'trusted-ca.pem'), caPem);
    const env = { ANDROID_SIGNING_DIR: signing };
    expect(readDomainConfig({ base: repo, env })).toMatchObject({
      dir: signing,
      apiOrigin: 'https://photos.home.arpa',
      caFile: join(signing, 'trusted-ca.pem'),
      caPem,
    });
    expect(readDomainConfig({ base, env }).dir).toBe(join(base, '.android'));
  });

  it('writes the generated network security resources', () => {
    const { base, signing } = workspace();
    const env = loadAndroidEnv({ base, env: { ANDROID_SIGNING_DIR: signing } });
    expect(prepareSecurityResources(env, base).domains).toEqual([
      'photos.home.arpa',
      'media.home.arpa',
    ]);
    const res = securityResDir(base);
    expect(
      readFileSync(join(res, 'xml', 'network_security_config.xml'), 'utf8'),
    ).toContain('photos.home.arpa');
    expect(readFileSync(join(res, 'raw', 'private_ca.pem'), 'utf8')).toContain(
      'BEGIN CERTIFICATE',
    );

    const systemOnly = prepareSecurityResources(
      { ANDROID_API_ORIGIN: 'https://photos.home.arpa' },
      base,
    );
    expect(systemOnly.domains).toEqual([]);
    expect(
      readFileSync(join(res, 'xml', 'network_security_config.xml'), 'utf8'),
    ).not.toContain('domain-config');
  });
});

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildManifest,
  parseNotes,
  parseSignerSha256,
} from './android-release-manifest.mjs';

const apk = fileURLToPath(import.meta.url);
const script = fileURLToPath(
  new URL('./android-release-manifest.mjs', import.meta.url),
);
const digest = 'ab'.repeat(32);

describe('android-release-manifest', () => {
  it('builds the release manifest with streamed size and checksum', async () => {
    const manifest = await buildManifest({
      apk,
      versionName: '1.2.3',
      versionCode: '1002003',
      minSupported: '1000000',
      notes: '- Respaldo automático\n\n* Cargas reanudables\n',
      gitRevision: 'ABCDEF1',
      signerSha256: `Signer #1 certificate SHA-256 digest: ${digest.toUpperCase()}`,
      now: new Date('2027-01-02T03:04:05.000Z'),
    });
    expect(manifest).toEqual({
      versionName: '1.2.3',
      versionCode: 1002003,
      minSupportedVersionCode: 1000000,
      publishedAt: '2027-01-02T03:04:05.000Z',
      sizeBytes: statSync(apk).size,
      sha256: createHash('sha256').update(readFileSync(apk)).digest('hex'),
      downloadUrl: '/api/v1/android/release/apk',
      releaseNotes: ['Respaldo automático', 'Cargas reanudables'],
      minAndroidSdk: 24,
      gitRevision: 'abcdef1',
      signerSha256: digest,
    });
  });

  it('rejects inconsistent versions and malformed inputs', async () => {
    const base = { apk, versionName: '1.0.0', versionCode: '5' };
    await expect(buildManifest({ ...base, minSupported: '6' })).rejects.toThrow(
      'minSupportedVersionCode',
    );
    await expect(
      buildManifest({ ...base, versionCode: '1.5' }),
    ).rejects.toThrow('versionCode');
    await expect(
      buildManifest({ ...base, versionName: '../1.0' }),
    ).rejects.toThrow('versionName');
    expect(() => parseSignerSha256('ab:cd')).toThrow('firmante');
    expect(parseSignerSha256(digest.match(/../g)?.join(':'))).toBe(digest);
    expect(() => parseNotes('x'.repeat(501))).toThrow('500');
  });

  it('prints the manifest from the command line', () => {
    const result = spawnSync(
      process.execPath,
      [
        script,
        '--apk',
        apk,
        '--version-name',
        '2.0.0',
        '--version-code',
        '7',
        '--notes',
        'Primera versión',
      ],
      { encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      versionCode: 7,
      minSupportedVersionCode: 1,
      releaseNotes: ['Primera versión'],
    });
  });
});

import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { androidReleases } from '../src/modules/android/releases.js';

let workspace: string;
let directory: string;

const apk = () =>
  Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), randomBytes(64)]);
const fields = (versionCode: number) => ({
  versionName: `1.${versionCode}.0`,
  versionCode,
  minSupportedVersionCode: 1,
  minAndroidSdk: 24,
  releaseNotes: ['Mejoras'],
});

async function source(data: Buffer) {
  const path = join(workspace, `${randomBytes(4).toString('hex')}.apk`);
  await fs.writeFile(path, data);
  return path;
}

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
  it('publica, conserva la anterior y retira las antiguas', async () => {
    const releases = androidReleases(directory);
    expect(await releases.current()).toBeUndefined();
    const first = apk();
    const published = await releases.publish(await source(first), fields(1));
    expect(published).toMatchObject({
      versionCode: 1,
      sizeBytes: first.length,
      sha256: createHash('sha256').update(first).digest('hex'),
      downloadUrl: '/api/v1/android/release/apk',
    });
    await releases.publish(await source(apk()), fields(2));
    await releases.publish(await source(apk()), fields(3));
    expect((await releases.current())?.versionCode).toBe(3);
    expect((await fs.readdir(directory)).sort()).toEqual([
      '2.apk',
      '3.apk',
      'index.json',
    ]);
    expect(await releases.retirePrevious()).toBe(true);
    expect(await fs.readdir(directory)).not.toContain('2.apk');
    expect(await releases.retirePrevious()).toBe(false);
  });

  it('rechaza versiones no superiores, huellas distintas y archivos no ZIP', async () => {
    const releases = androidReleases(directory);
    await releases.publish(await source(apk()), fields(5));
    await expect(
      releases.publish(await source(apk()), fields(5)),
    ).rejects.toMatchObject({ status: 409, code: 'ANDROID_VERSION_NOT_NEWER' });
    await expect(
      releases.publish(await source(apk()), {
        ...fields(6),
        sha256: '0'.repeat(64),
      }),
    ).rejects.toMatchObject({ status: 422, code: 'ANDROID_APK_MISMATCH' });
    await expect(
      releases.publish(await source(randomBytes(64)), fields(7)),
    ).rejects.toMatchObject({ status: 422, code: 'ANDROID_APK_INVALID' });
    expect((await releases.current())?.versionCode).toBe(5);
    expect((await fs.readdir(directory)).sort()).toEqual([
      '5.apk',
      'index.json',
    ]);
  });
});

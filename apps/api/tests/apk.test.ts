import { describe, expect, it } from 'vitest';
import { ApkFormatError, inspectApkBuffer } from '../src/lib/apk/index.js';
import {
  apkFixture,
  createSigner,
  manifestFixture,
  rsaPkcs1Sha512,
  rsaPss,
  sha256,
} from './fixtures/apk.js';

const ec = createSigner('ec');

describe('inspección de APK', () => {
  it('lee el manifiesto binario', async () => {
    const apk = apkFixture({
      signer: ec,
      manifest: {
        versionCode: 2_003_004,
        versionName: '2.3.4',
        minSdkVersion: 26,
        targetSdkVersion: 35,
      },
    });
    const result = await inspectApkBuffer(apk);
    expect(result).toMatchObject({
      sizeBytes: apk.length,
      sha256: sha256(apk),
      manifest: {
        packageName: 'dev.julidiossa.photos',
        versionCode: 2_003_004,
        versionName: '2.3.4',
        minSdkVersion: 26,
        targetSdkVersion: 35,
        debuggable: false,
        testOnly: false,
      },
    });
  });

  it('detecta depuración y marca de pruebas', async () => {
    const { manifest } = await inspectApkBuffer(
      apkFixture({
        signer: ec,
        manifest: { debuggable: true, testOnly: true },
      }),
    );
    expect(manifest).toMatchObject({ debuggable: true, testOnly: true });
  });

  it.each([
    ['EC', ec, undefined],
    ['RSA PKCS#1', createSigner('rsa'), undefined],
    ['RSA PSS y SHA-512', createSigner('rsa'), [rsaPss, rsaPkcs1Sha512]],
    ['DSA', createSigner('dsa'), undefined],
  ])('verifica firmas v2 y v3 %s', async (_name, signer, algorithms) => {
    const { signature } = await inspectApkBuffer(
      apkFixture({ signer, ...(algorithms ? { algorithms } : {}) }),
    );
    expect(signature).toEqual({
      schemes: ['v2', 'v3'],
      verified: true,
      signerSha256: signer.sha256,
      signerSubject: expect.stringContaining('CN=Photos Release'),
      debugCertificate: false,
    });
  });

  it('rechaza contenido modificado después de firmar', async () => {
    const { signature } = await inspectApkBuffer(
      apkFixture({ signer: ec, tamper: true }),
    );
    expect(signature.verified).toBe(false);
    expect(signature.problem).toMatch(/se modificó/);
  });

  it('rechaza una firma que no corresponde a la clave', async () => {
    const other = createSigner('ec');
    const { signature } = await inspectApkBuffer(
      apkFixture({ signer: { ...ec, privateKey: other.privateKey } }),
    );
    expect(signature).toMatchObject({
      verified: false,
      problem: 'La firma del APK no es válida.',
    });
  });

  it('distingue APK sin firma y solo con firma v1', async () => {
    expect(
      (await inspectApkBuffer(apkFixture({ schemes: [] }))).signature,
    ).toMatchObject({ schemes: [], verified: false });
    expect(
      (await inspectApkBuffer(apkFixture({ schemes: [], v1: true }))).signature,
    ).toMatchObject({ schemes: ['v1'], verified: false });
  });

  it('reconoce el certificado de depuración', async () => {
    const debug = createSigner('ec', 'Android Debug');
    const { signature } = await inspectApkBuffer(
      apkFixture({ signer: debug, schemes: ['v2'] }),
    );
    expect(signature).toMatchObject({
      schemes: ['v2'],
      verified: true,
      debugCertificate: true,
    });
  });

  it('rechaza archivos que no son APK', async () => {
    await expect(
      inspectApkBuffer(Buffer.from('no es un zip')),
    ).rejects.toBeInstanceOf(ApkFormatError);
    const manifest = manifestFixture();
    await expect(
      inspectApkBuffer(apkFixture({ signer: ec }).subarray(0, manifest.length)),
    ).rejects.toBeInstanceOf(ApkFormatError);
  });
});

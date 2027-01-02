import { createHash } from 'node:crypto';
import {
  type AndroidManifestInfo,
  ManifestError,
  parseAndroidManifest,
} from './axml.js';
import {
  contentDigests,
  SignatureError,
  schemeV2Id,
  schemeV3Id,
  type VerifiedSigner,
  verifySchemeBlock,
} from './signature.js';
import {
  ApkFormatError,
  type ByteSource,
  bufferSource,
  fileSource,
} from './source.js';
import { readSigningBlock, readZipEntry, readZipLayout } from './zip.js';

export type { AndroidManifestInfo } from './axml.js';
export { ApkFormatError, bufferSource, type ByteSource } from './source.js';

export type SignatureScheme = 'v1' | 'v2' | 'v3';

export interface ApkSignatureReport {
  /** Schemes present in the archive, verified or not. */
  schemes: SignatureScheme[];
  /** True when every v2/v3 block present verified and at least one exists. */
  verified: boolean;
  problem?: string;
  signerSha256?: string;
  signerSubject?: string;
  debugCertificate: boolean;
}

export interface ApkInspection {
  sizeBytes: number;
  sha256: string;
  manifest: AndroidManifestInfo;
  signature: ApkSignatureReport;
}

const maxManifestBytes = 4 * 1024 ** 2;
const v1Signature = /^META-INF\/[^/]+\.(?:RSA|DSA|EC)$/i;

async function fileDigest(source: ByteSource) {
  const hash = createHash('sha256');
  const step = 4 * 1024 ** 2;
  for (let position = 0; position < source.size; position += step)
    hash.update(
      await source.read(position, Math.min(step, source.size - position)),
    );
  return hash.digest('hex');
}

/**
 * Reads the manifest and verifies the APK Signature Scheme v2/v3 blocks,
 * content digests included. Structural problems throw ApkFormatError; signature
 * problems are reported so the caller can explain every failed check.
 */
export async function inspectApkSource(
  source: ByteSource,
): Promise<ApkInspection> {
  try {
    const layout = await readZipLayout(source);
    const entry = layout.entries.find(
      ({ name }) => name === 'AndroidManifest.xml',
    );
    if (!entry)
      throw new ApkFormatError('El APK no contiene AndroidManifest.xml.');
    const manifest = parseAndroidManifest(
      await readZipEntry(source, entry, maxManifestBytes),
    );
    const schemes: SignatureScheme[] = layout.entries.some(({ name }) =>
      v1Signature.test(name),
    )
      ? ['v1']
      : [];
    const signature: ApkSignatureReport = {
      schemes,
      verified: false,
      debugCertificate: false,
    };
    const block = await readSigningBlock(source, layout);
    const blocks = (
      [
        ['v2', block?.pairs.get(schemeV2Id)],
        ['v3', block?.pairs.get(schemeV3Id)],
      ] as const
    ).filter((item): item is ['v2' | 'v3', Buffer] => item[1] !== undefined);
    schemes.push(...blocks.map(([scheme]) => scheme));
    if (block && blocks.length) {
      try {
        const signers: VerifiedSigner[] = blocks.map(([scheme, value]) =>
          verifySchemeBlock(value, scheme),
        );
        const kinds = signers.flatMap((signer) => [...signer.digests.keys()]);
        const actual = await contentDigests(source, layout, block, kinds);
        for (const signer of signers)
          for (const [kind, expected] of signer.digests)
            if (!actual.get(kind)?.equals(expected))
              throw new SignatureError(
                `El contenido del APK no coincide con su firma ${signer.scheme}: el archivo se modificó después de firmarlo.`,
              );
        // v3 carries the current signer when the key was rotated.
        const main = signers.at(-1) as VerifiedSigner;
        signature.verified = true;
        signature.signerSha256 = main.certificateSha256;
        signature.signerSubject = main.certificate.subject;
        signature.debugCertificate = /(^|\n|,\s*)CN=Android Debug(\n|,|$)/.test(
          main.certificate.subject,
        );
      } catch (error) {
        if (!(error instanceof SignatureError)) throw error;
        signature.problem = error.message;
      }
    }
    return {
      sizeBytes: source.size,
      sha256: await fileDigest(source),
      manifest,
      signature,
    };
  } catch (error) {
    if (error instanceof ManifestError) throw new ApkFormatError(error.message);
    if (error instanceof ApkFormatError) throw error;
    if (error instanceof RangeError)
      throw new ApkFormatError('El APK está dañado.');
    throw error;
  }
}

export async function inspectApk(path: string) {
  const source = await fileSource(path);
  try {
    return await inspectApkSource(source);
  } finally {
    await source.close();
  }
}

export function inspectApkBuffer(buffer: Buffer) {
  return inspectApkSource(bufferSource(buffer));
}

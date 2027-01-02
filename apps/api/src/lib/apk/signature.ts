import {
  constants,
  createHash,
  createPublicKey,
  type KeyObject,
  verify,
  X509Certificate,
} from 'node:crypto';
import type { ByteSource } from './source.js';
import type { SigningBlock, ZipLayout } from './zip.js';

export const schemeV2Id = 0x7109871a;
export const schemeV3Id = 0xf05368c0;

type ContentDigest = 'sha256' | 'sha512';

interface Algorithm {
  key: 'rsa' | 'ec' | 'dsa';
  hash: 'sha256' | 'sha512';
  pssSalt?: number;
  /** Verity digests cover a Merkle tree and are not recomputed here. */
  content: ContentDigest | 'verity';
}

/** Signature algorithm ids of APK Signature Scheme v2/v3. */
const algorithms = new Map<number, Algorithm>([
  [0x0101, { key: 'rsa', hash: 'sha256', pssSalt: 32, content: 'sha256' }],
  [0x0102, { key: 'rsa', hash: 'sha512', pssSalt: 64, content: 'sha512' }],
  [0x0103, { key: 'rsa', hash: 'sha256', content: 'sha256' }],
  [0x0104, { key: 'rsa', hash: 'sha512', content: 'sha512' }],
  [0x0201, { key: 'ec', hash: 'sha256', content: 'sha256' }],
  [0x0202, { key: 'ec', hash: 'sha512', content: 'sha512' }],
  [0x0301, { key: 'dsa', hash: 'sha256', content: 'sha256' }],
  [0x0421, { key: 'rsa', hash: 'sha256', content: 'verity' }],
  [0x0422, { key: 'ec', hash: 'sha256', content: 'verity' }],
  [0x0423, { key: 'dsa', hash: 'sha256', content: 'verity' }],
]);

export class SignatureError extends Error {}

class Reader {
  private position = 0;
  constructor(private readonly buffer: Buffer) {}
  get remaining() {
    return this.buffer.length - this.position;
  }
  u32() {
    if (this.remaining < 4) throw new SignatureError('Firma APK truncada.');
    const value = this.buffer.readUInt32LE(this.position);
    this.position += 4;
    return value;
  }
  prefixed() {
    const length = this.u32();
    if (length > this.remaining)
      throw new SignatureError('Firma APK truncada.');
    const value = this.buffer.subarray(this.position, this.position + length);
    this.position += length;
    return value;
  }
  list() {
    const reader = new Reader(this.prefixed());
    const items: Buffer[] = [];
    while (reader.remaining) items.push(reader.prefixed());
    return items;
  }
}

interface ParsedSigner {
  signedData: Buffer;
  digests: { algorithm: number; digest: Buffer }[];
  certificates: Buffer[];
  signatures: { algorithm: number; signature: Buffer }[];
  publicKey: Buffer;
}

function parseSigner(buffer: Buffer, v3: boolean): ParsedSigner {
  const reader = new Reader(buffer);
  const signedData = reader.prefixed();
  let sdkRange: [number, number] | undefined;
  if (v3) sdkRange = [reader.u32(), reader.u32()];
  const signatures = reader.list().map((item) => {
    const entry = new Reader(item);
    return { algorithm: entry.u32(), signature: entry.prefixed() };
  });
  const publicKey = reader.prefixed();
  const data = new Reader(signedData);
  const digests = data.list().map((item) => {
    const entry = new Reader(item);
    return { algorithm: entry.u32(), digest: entry.prefixed() };
  });
  const certificates = data.list();
  if (v3 && sdkRange) {
    const signedRange = [data.u32(), data.u32()];
    if (signedRange[0] !== sdkRange[0] || signedRange[1] !== sdkRange[1])
      throw new SignatureError(
        'Los niveles de SDK firmados no coinciden con los del firmante (v3).',
      );
  }
  return { signedData, digests, certificates, signatures, publicKey };
}

function checkSignatures(signer: ParsedSigner, key: KeyObject) {
  const supported = signer.signatures.filter(({ algorithm }) =>
    algorithms.has(algorithm),
  );
  if (!signer.signatures.length)
    throw new SignatureError('El firmante no incluye ninguna firma.');
  if (!supported.length)
    throw new SignatureError('La firma usa un algoritmo no admitido.');
  for (const { algorithm, signature } of supported) {
    const spec = algorithms.get(algorithm) as Algorithm;
    if (key.asymmetricKeyType !== spec.key)
      throw new SignatureError(
        'La clave pública no corresponde al algoritmo de la firma.',
      );
    const ok = verify(
      spec.hash,
      signer.signedData,
      spec.pssSalt
        ? {
            key,
            padding: constants.RSA_PKCS1_PSS_PADDING,
            saltLength: spec.pssSalt,
          }
        : spec.key === 'rsa'
          ? { key, padding: constants.RSA_PKCS1_PADDING }
          : key,
      signature,
    );
    if (!ok) throw new SignatureError('La firma del APK no es válida.');
  }
  const signed = signer.signatures.map(({ algorithm }) => algorithm).sort();
  const digested = signer.digests.map(({ algorithm }) => algorithm).sort();
  if (signed.join() !== digested.join())
    throw new SignatureError(
      'Los algoritmos de firma y de resumen del APK no coinciden.',
    );
}

export interface VerifiedSigner {
  scheme: 'v2' | 'v3';
  certificate: X509Certificate;
  certificateSha256: string;
  /** Content digests by algorithm, to be compared with the archive. */
  digests: Map<ContentDigest, Buffer>;
}

/** Verifies the signed data of the only signer of a v2 or v3 block. */
export function verifySchemeBlock(
  value: Buffer,
  scheme: 'v2' | 'v3',
): VerifiedSigner {
  const signers = new Reader(value).list();
  if (!signers.length)
    throw new SignatureError(`La firma ${scheme} no tiene firmantes.`);
  if (signers.length > 1)
    throw new SignatureError(
      `La firma ${scheme} tiene varios firmantes; Photos admite uno.`,
    );
  const signer = parseSigner(signers[0] as Buffer, scheme === 'v3');
  let key: KeyObject;
  try {
    key = createPublicKey({
      key: signer.publicKey,
      format: 'der',
      type: 'spki',
    });
  } catch {
    throw new SignatureError('La clave pública de la firma no es válida.');
  }
  checkSignatures(signer, key);
  const first = signer.certificates[0];
  if (!first)
    throw new SignatureError(
      'La firma no incluye el certificado del firmante.',
    );
  let certificate: X509Certificate;
  try {
    certificate = new X509Certificate(first);
  } catch {
    throw new SignatureError('El certificado del firmante no es válido.');
  }
  const certificateKey = certificate.publicKey.export({
    format: 'der',
    type: 'spki',
  });
  if (!Buffer.from(certificateKey).equals(signer.publicKey))
    throw new SignatureError(
      'La clave pública no coincide con el certificado del firmante.',
    );
  const digests = new Map<ContentDigest, Buffer>();
  for (const { algorithm, digest } of signer.digests) {
    const content = algorithms.get(algorithm)?.content;
    if (!content || content === 'verity') continue;
    const known = digests.get(content);
    if (known && !known.equals(digest))
      throw new SignatureError('La firma declara resúmenes contradictorios.');
    digests.set(content, digest);
  }
  if (!digests.size)
    throw new SignatureError(
      'La firma no incluye un resumen de contenido verificable.',
    );
  return {
    scheme,
    certificate,
    certificateSha256: createHash('sha256').update(first).digest('hex'),
    digests,
  };
}

const chunkSize = 1024 ** 2;

function u32(value: number) {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value);
  return buffer;
}

/**
 * Chunked content digests of v2/v3: ZIP entries, central directory and EOCD
 * whose central-directory offset points at the signing block.
 */
export async function contentDigests(
  source: ByteSource,
  layout: ZipLayout,
  block: SigningBlock,
  kinds: Iterable<ContentDigest>,
) {
  const eocd = Buffer.from(layout.eocd);
  eocd.writeUInt32LE(block.offset, 16);
  const sections: (
    | { start: number; end: number }
    | { buffer: Buffer; start: 0; end: number }
  )[] = [
    { start: 0, end: block.offset },
    {
      start: layout.centralDirectoryOffset,
      end: layout.centralDirectoryOffset + layout.centralDirectorySize,
    },
    { buffer: eocd, start: 0, end: eocd.length },
  ];
  const chunks = sections.reduce(
    (total, { start, end }) => total + Math.ceil((end - start) / chunkSize),
    0,
  );
  const selected = [...new Set(kinds)];
  const tops = selected.map((kind) =>
    createHash(kind)
      .update(Buffer.from([0x5a]))
      .update(u32(chunks)),
  );
  for (const section of sections) {
    for (let start = section.start; start < section.end; start += chunkSize) {
      const length = Math.min(chunkSize, section.end - start);
      const chunk =
        'buffer' in section
          ? section.buffer.subarray(start, start + length)
          : await source.read(start, length);
      selected.forEach((kind, index) => {
        tops[index]?.update(
          createHash(kind)
            .update(Buffer.from([0xa5]))
            .update(u32(length))
            .update(chunk)
            .digest(),
        );
      });
    }
  }
  return new Map(selected.map((kind, index) => [kind, tops[index]?.digest()]));
}

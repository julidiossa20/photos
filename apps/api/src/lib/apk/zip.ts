import { inflateRawSync } from 'node:zlib';
import { ApkFormatError, type ByteSource } from './source.js';

export interface ZipEntry {
  name: string;
  flags: number;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

export interface ZipLayout {
  /** End of central directory record, comment included. */
  eocd: Buffer;
  eocdOffset: number;
  centralDirectoryOffset: number;
  centralDirectorySize: number;
  entries: ZipEntry[];
}

const eocdSignature = 0x06054b50;
const centralSignature = 0x02014b50;
const localSignature = 0x04034b50;
const maxComment = 0xffff;
const maxCentralDirectory = 16 * 1024 ** 2;

const invalid = (message = 'El archivo no es un APK (ZIP) válido.') =>
  new ApkFormatError(message);

/**
 * Reads the end of central directory and the central directory. APKs must
 * place the central directory right before the EOCD record and cannot use
 * ZIP64 or multiple disks.
 */
export async function readZipLayout(source: ByteSource): Promise<ZipLayout> {
  if (source.size < 22) throw invalid();
  const tailLength = Math.min(source.size, maxComment + 22);
  const tailStart = source.size - tailLength;
  const tail = await source.read(tailStart, tailLength);
  let found = -1;
  for (let index = tail.length - 22; index >= 0; index--) {
    if (
      tail.readUInt32LE(index) === eocdSignature &&
      tail.readUInt16LE(index + 20) === tail.length - index - 22
    ) {
      found = index;
      break;
    }
  }
  if (found < 0) throw invalid();
  const eocd = Buffer.from(tail.subarray(found));
  const eocdOffset = tailStart + found;
  const disk = eocd.readUInt16LE(4);
  const centralDisk = eocd.readUInt16LE(6);
  const diskEntries = eocd.readUInt16LE(8);
  const count = eocd.readUInt16LE(10);
  const centralDirectorySize = eocd.readUInt32LE(12);
  const centralDirectoryOffset = eocd.readUInt32LE(16);
  if (disk !== 0 || centralDisk !== 0 || diskEntries !== count)
    throw invalid('El APK no puede ocupar varios volúmenes ZIP.');
  if (count === 0xffff || centralDirectoryOffset === 0xffffffff)
    throw invalid('El APK usa ZIP64, que Android no admite.');
  if (
    centralDirectoryOffset + centralDirectorySize !== eocdOffset ||
    centralDirectorySize > maxCentralDirectory
  )
    throw invalid('El directorio central del ZIP no está donde se espera.');
  const central = await source.read(
    centralDirectoryOffset,
    centralDirectorySize,
  );
  const entries: ZipEntry[] = [];
  let position = 0;
  for (let index = 0; index < count; index++) {
    if (
      position + 46 > central.length ||
      central.readUInt32LE(position) !== centralSignature
    )
      throw invalid('El directorio central del ZIP está dañado.');
    const nameLength = central.readUInt16LE(position + 28);
    const extraLength = central.readUInt16LE(position + 30);
    const commentLength = central.readUInt16LE(position + 32);
    const end = position + 46 + nameLength + extraLength + commentLength;
    if (end > central.length)
      throw invalid('El directorio central del ZIP está dañado.');
    entries.push({
      name: central.toString('utf8', position + 46, position + 46 + nameLength),
      flags: central.readUInt16LE(position + 8),
      method: central.readUInt16LE(position + 10),
      compressedSize: central.readUInt32LE(position + 20),
      uncompressedSize: central.readUInt32LE(position + 24),
      localHeaderOffset: central.readUInt32LE(position + 42),
    });
    position = end;
  }
  if (position !== central.length)
    throw invalid('El directorio central del ZIP está dañado.');
  return {
    eocd,
    eocdOffset,
    centralDirectoryOffset,
    centralDirectorySize,
    entries,
  };
}

/** Uncompressed content of a stored or deflated entry, bounded by `maxBytes`. */
export async function readZipEntry(
  source: ByteSource,
  entry: ZipEntry,
  maxBytes: number,
) {
  if (entry.flags & 0x1)
    throw invalid(`${entry.name} está cifrado dentro del APK.`);
  if (entry.uncompressedSize > maxBytes || entry.compressedSize > maxBytes)
    throw invalid(`${entry.name} es demasiado grande.`);
  const header = await source.read(entry.localHeaderOffset, 30);
  if (header.readUInt32LE(0) !== localSignature)
    throw invalid(`La cabecera local de ${entry.name} está dañada.`);
  const start =
    entry.localHeaderOffset +
    30 +
    header.readUInt16LE(26) +
    header.readUInt16LE(28);
  const data = await source.read(start, entry.compressedSize);
  let content: Buffer;
  if (entry.method === 0) content = data;
  else if (entry.method === 8)
    try {
      content = inflateRawSync(data, { maxOutputLength: maxBytes });
    } catch {
      throw invalid(`No se pudo descomprimir ${entry.name}.`);
    }
  else throw invalid(`${entry.name} usa una compresión no admitida.`);
  if (content.length !== entry.uncompressedSize)
    throw invalid(`El tamaño de ${entry.name} no coincide.`);
  return content;
}

export interface SigningBlock {
  /** Offset of the block's first byte, i.e. the end of the ZIP entries. */
  offset: number;
  pairs: Map<number, Buffer>;
}

const blockMagic = Buffer.from('APK Sig Block 42', 'ascii');
const maxBlock = 64 * 1024 ** 2;

/**
 * Locates the APK Signing Block right before the central directory. Returns
 * undefined when the APK has none (unsigned or JAR-signed only).
 */
export async function readSigningBlock(
  source: ByteSource,
  layout: ZipLayout,
): Promise<SigningBlock | undefined> {
  const end = layout.centralDirectoryOffset;
  if (end < 32) return undefined;
  const footer = await source.read(end - 24, 24);
  if (!footer.subarray(8).equals(blockMagic)) return undefined;
  const size = footer.readBigUInt64LE(0);
  if (size < 24n || size > BigInt(maxBlock) || size + 8n > BigInt(end))
    throw invalid('El bloque de firma del APK está dañado.');
  const offset = end - Number(size) - 8;
  const block = await source.read(offset, Number(size) + 8);
  if (block.readBigUInt64LE(0) !== size)
    throw invalid('El bloque de firma del APK está dañado.');
  const pairs = new Map<number, Buffer>();
  let position = 8;
  const limit = block.length - 24;
  while (position < limit) {
    if (position + 12 > limit)
      throw invalid('El bloque de firma del APK está dañado.');
    const length = block.readBigUInt64LE(position);
    if (length < 4n || length > BigInt(limit - position - 8))
      throw invalid('El bloque de firma del APK está dañado.');
    const id = block.readUInt32LE(position + 8);
    const value = block.subarray(position + 12, position + 8 + Number(length));
    if (!pairs.has(id)) pairs.set(id, value);
    position += 8 + Number(length);
  }
  return { offset, pairs };
}

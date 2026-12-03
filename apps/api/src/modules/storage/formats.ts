import type { FileHandle } from 'node:fs/promises';
import { StorageError } from './errors.js';

async function read(handle: FileHandle, size: number, position: number) {
  const buffer = Buffer.alloc(size);
  const { bytesRead } = await handle.read(buffer, 0, size, position);
  if (bytesRead !== size) throw new StorageError('INVALID_MEDIA');
  return buffer;
}

const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');
const pngEnd = Buffer.from('0000000049454e44ae426082', 'hex');

async function checkMp4(handle: FileHandle, size: number) {
  let position = 0;
  let movie = false;
  let media = false;
  // Skip track and sample payloads while checking top-level box boundaries.
  for (let count = 0; position < size && count < 10_000; count++) {
    const header = await read(handle, 8, position);
    const type = header.toString('latin1', 4);
    let length = header.readUInt32BE();
    let headerSize = 8;
    if (length === 1) {
      headerSize = 16;
      const extended = (await read(handle, 8, position + 8)).readBigUInt64BE();
      if (extended > BigInt(size - position))
        throw new StorageError('INVALID_MEDIA');
      length = Number(extended);
    } else if (length === 0) {
      length = size - position;
    }
    if (length < headerSize || length > size - position)
      throw new StorageError('INVALID_MEDIA');
    if (position === 0) {
      const payload = length - headerSize;
      if (type !== 'ftyp' || payload < 8 || payload > 4096 || payload % 4 !== 0)
        throw new StorageError('INVALID_MEDIA');
      const brands = await read(handle, payload, headerSize);
      const compatible = [brands.toString('latin1', 0, 4)];
      for (let offset = 8; offset < payload; offset += 4)
        compatible.push(brands.toString('latin1', offset, offset + 4));
      if (
        !compatible.some((brand) =>
          /^(isom|iso[2-9]|mp4[12]|avc1|M4V )$/.test(brand),
        )
      )
        throw new StorageError('INVALID_MEDIA');
    }
    if (type === 'moov' && length > headerSize) movie = true;
    if (type === 'mdat' && length > headerSize) media = true;
    position += length;
  }
  if (position !== size || !movie || !media)
    throw new StorageError('INVALID_MEDIA');
  return 'video/mp4' as const;
}

export async function detectMediaFormat(handle: FileHandle, size: number) {
  if (size < 12) throw new StorageError('INVALID_MEDIA');
  const start = await read(handle, 12, 0);
  if (
    start[0] === 0xff &&
    start[1] === 0xd8 &&
    start[2] === 0xff &&
    (await read(handle, 2, size - 2)).equals(Buffer.from([0xff, 0xd9]))
  )
    return 'image/jpeg' as const;
  if (start.subarray(0, 8).equals(pngSignature)) {
    if (
      size < 45 ||
      start.readUInt32BE(8) !== 13 ||
      (await read(handle, 4, 12)).toString() !== 'IHDR' ||
      !(await read(handle, 12, size - 12)).equals(pngEnd)
    )
      throw new StorageError('INVALID_MEDIA');
    return 'image/png' as const;
  }
  if (start.toString('latin1', 4, 8) === 'ftyp') return checkMp4(handle, size);
  throw new StorageError('INVALID_MEDIA');
}

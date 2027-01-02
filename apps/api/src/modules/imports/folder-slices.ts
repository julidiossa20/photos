import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { z } from 'zod';
import {
  checkVolume,
  openRegularFile,
  type StorageSettings,
} from '../storage/volume.js';
import {
  type TakeoutInput,
  takeoutLimits,
  validateTakeoutPath,
} from './takeout-input.js';

const manifest = z
  .array(
    z.strictObject({
      path: z.string().min(1).max(1024),
      size: z.number().int().min(0).max(takeoutLimits.entryBytes),
    }),
  )
  .min(1)
  .max(takeoutLimits.entries);

export async function folderSlices(
  storage: StorageSettings,
  file: string,
  size: number,
  cap: number,
) {
  const device = await checkVolume(storage);
  const source = await openRegularFile(file, device);
  const invalid = () =>
    new Error('La carpeta enviada no coincide con los archivos indicados.');
  try {
    if (
      source.size !== size ||
      size < 5 ||
      size > 16 * 1024 ** 3 + 8 * 1024 ** 2 + 4
    )
      throw invalid();
    const prefix = Buffer.alloc(4);
    if ((await source.handle.read(prefix, 0, 4, 0)).bytesRead !== 4)
      throw invalid();
    const length = prefix.readUInt32LE();
    if (!length || length > 8 * 1024 ** 2 || 4 + length > size) throw invalid();
    const header = Buffer.alloc(length);
    if ((await source.handle.read(header, 0, length, 4)).bytesRead !== length)
      throw invalid();
    const files = manifest.parse(JSON.parse(header.toString('utf8')));
    const seen = new Set<string>();
    let cursor = 4 + length;
    for (const entry of files) {
      validateTakeoutPath(entry.path);
      if (entry.path.endsWith('/') || seen.has(entry.path) || entry.size > cap)
        throw invalid();
      seen.add(entry.path);
      cursor += entry.size;
    }
    if (cursor !== size || size - 4 - length > 16 * 1024 ** 3) throw invalid();
    return async function* entries(): AsyncGenerator<TakeoutInput> {
      let start = 4 + length;
      const buffer = Buffer.alloc(1024 ** 2);
      const input = await openRegularFile(file, device);
      try {
        for (const entry of files) {
          const offset = start;
          const end = offset + entry.size;
          const hash = createHash('sha256');
          while (start < end) {
            const { bytesRead } = await input.handle.read(
              buffer,
              0,
              Math.min(end - start, buffer.length),
              start,
            );
            if (!bytesRead) throw invalid();
            hash.update(buffer.subarray(0, bytesRead));
            start += bytesRead;
          }
          yield {
            ...entry,
            hash: hash.digest('hex'),
            open: async () => {
              if (!entry.size) return Readable.from([]);
              const original = await openRegularFile(file, device);
              if (original.size !== size) {
                await original.handle.close();
                throw invalid();
              }
              return original.handle.createReadStream({
                start: offset,
                end: end - 1,
              });
            },
          };
        }
      } finally {
        await input.handle.close();
      }
    };
  } finally {
    await source.handle.close();
  }
}

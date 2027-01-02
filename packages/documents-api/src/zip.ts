import type { Readable, Writable } from 'node:stream';
import { crc32 } from 'node:zlib';

const limit = 0xffff_fff0;
type Entry = { name: Buffer; crc: number; size: number; offset: number };

/**
 * Minimal store-only ZIP writer that streams straight to the response, so no
 * temporary archive is kept on disk. Entries are limited to classic ZIP sizes.
 */
export function zipWriter(output: Writable) {
  const entries: Entry[] = [];
  let offset = 0;
  const now = new Date();
  const time =
    (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date =
    ((Math.max(now.getFullYear(), 1980) - 1980) << 9) |
    ((now.getMonth() + 1) << 5) |
    now.getDate();

  async function write(chunk: Buffer) {
    if (output.destroyed) throw new Error('ZIP_ABORTED');
    offset += chunk.length;
    if (!output.write(chunk))
      await new Promise<void>((resolve) => {
        const done = () => {
          output.off('drain', done);
          output.off('close', done);
          resolve();
        };
        output.once('drain', done);
        output.once('close', done);
      });
  }

  return {
    /** Adds one file; `expected` guards against originals changed on disk. */
    async add(fileName: string, input: Readable, expected: number) {
      const name = Buffer.from(fileName, 'utf8');
      if (entries.length >= 0xfffe || offset + expected > limit)
        throw new Error('ZIP_TOO_LARGE');
      const start = offset;
      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(20, 4);
      // Bit 3: sizes and CRC follow the data; bit 11: UTF-8 names.
      header.writeUInt16LE(0x0808, 6);
      header.writeUInt16LE(0, 8);
      header.writeUInt16LE(time, 10);
      header.writeUInt16LE(date, 12);
      header.writeUInt16LE(name.length, 26);
      await write(Buffer.concat([header, name]));
      let crc = 0;
      let size = 0;
      try {
        for await (const chunk of input) {
          const bytes = chunk as Buffer;
          crc = crc32(bytes, crc);
          size += bytes.length;
          if (size > expected) throw new Error('ZIP_SIZE_MISMATCH');
          await write(bytes);
        }
      } finally {
        input.destroy();
      }
      if (size !== expected) throw new Error('ZIP_SIZE_MISMATCH');
      const descriptor = Buffer.alloc(16);
      descriptor.writeUInt32LE(0x08074b50, 0);
      descriptor.writeUInt32LE(crc >>> 0, 4);
      descriptor.writeUInt32LE(size, 8);
      descriptor.writeUInt32LE(size, 12);
      await write(descriptor);
      entries.push({ name, crc: crc >>> 0, size, offset: start });
    },
    async finish() {
      const start = offset;
      for (const entry of entries) {
        const header = Buffer.alloc(46);
        header.writeUInt32LE(0x02014b50, 0);
        header.writeUInt16LE(20, 4);
        header.writeUInt16LE(20, 6);
        header.writeUInt16LE(0x0808, 8);
        header.writeUInt16LE(0, 10);
        header.writeUInt16LE(time, 12);
        header.writeUInt16LE(date, 14);
        header.writeUInt32LE(entry.crc, 16);
        header.writeUInt32LE(entry.size, 20);
        header.writeUInt32LE(entry.size, 24);
        header.writeUInt16LE(entry.name.length, 28);
        header.writeUInt32LE(entry.offset, 42);
        await write(Buffer.concat([header, entry.name]));
      }
      const end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0);
      end.writeUInt16LE(entries.length, 8);
      end.writeUInt16LE(entries.length, 10);
      end.writeUInt32LE(offset - start, 12);
      end.writeUInt32LE(start, 16);
      await write(end);
      output.end();
    },
  };
}

/** Safe, unique archive names that keep the original extension. */
export function archiveName(
  used: Set<string>,
  label: string,
  originalName: string,
  folder = '',
) {
  const extension = /\.[^./\\]{1,10}$/.exec(originalName)?.[0] ?? '';
  let stem = label
    .replace(/[\p{Cc}\\/:*?"<>|]/gu, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 150);
  if (!stem) stem = 'documento';
  if (extension && stem.toLowerCase().endsWith(extension.toLowerCase()))
    stem = stem.slice(0, -extension.length) || 'documento';
  let candidate = `${folder}${stem}${extension}`;
  for (let copy = 2; used.has(candidate.toLowerCase()); copy++)
    candidate = `${folder}${stem} (${copy})${extension}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

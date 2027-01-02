import { open } from 'node:fs/promises';

/** Random-access bytes of an APK, either in memory or in a file. */
export interface ByteSource {
  readonly size: number;
  read(position: number, length: number): Promise<Buffer>;
}

/** Structural problem of the archive; its message is shown to administrators. */
export class ApkFormatError extends Error {}

const truncated = () => new ApkFormatError('El APK está truncado.');

export function bufferSource(buffer: Buffer): ByteSource {
  return {
    size: buffer.length,
    async read(position, length) {
      if (position < 0 || length < 0 || position + length > buffer.length)
        throw truncated();
      return buffer.subarray(position, position + length);
    },
  };
}

export async function fileSource(path: string) {
  const handle = await open(path, 'r');
  const { size } = await handle.stat();
  const source: ByteSource & { close(): Promise<void> } = {
    size,
    async read(position, length) {
      if (position < 0 || length < 0 || position + length > size)
        throw truncated();
      const buffer = Buffer.alloc(length);
      let offset = 0;
      while (offset < length) {
        const { bytesRead } = await handle.read(
          buffer,
          offset,
          length - offset,
          position + offset,
        );
        if (!bytesRead) throw truncated();
        offset += bytesRead;
      }
      return buffer;
    },
    close: () => handle.close(),
  };
  return source;
}

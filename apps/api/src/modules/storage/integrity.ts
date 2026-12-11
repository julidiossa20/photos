import { createHash } from 'node:crypto';
import { addAbortSignal, type Readable } from 'node:stream';
import type { FileIntegrity } from '@photos/shared';

export async function verifyOriginalBytes(
  { size, stream }: { size: number; stream: Readable },
  expectedSize: string,
  expectedHash: string,
  signal?: AbortSignal,
): Promise<FileIntegrity> {
  if (BigInt(size) !== BigInt(expectedSize)) {
    stream.destroy();
    return 'size-mismatch';
  }
  if (signal) addAbortSignal(signal, stream);
  const hash = createHash('sha256');
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex') === expectedHash ? 'ok' : 'hash-mismatch';
}

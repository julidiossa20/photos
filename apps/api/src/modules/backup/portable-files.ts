import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { inspectDirectory, openRegularFile } from '../storage/volume.js';

export const hash = z.string().regex(/^[0-9a-f]{64}$/);
export const header = z.union([
  z.strictObject({ version: z.literal(1), ownerId: z.uuid() }),
  z.strictObject({
    version: z.literal(2),
    ownerId: z.uuid(),
    scope: z.literal('family'),
  }),
]);
export const artifact = z.strictObject({
  path: z
    .string()
    .regex(
      /^(?:catalog\.ndjson|originals\/[0-9a-f]{64}|metadata\/[0-9a-f-]{36}\.json|sources\/[0-9a-f-]{36}\/[0-9a-f]{64}\.json)$/,
    ),
  bytes: z.number().int().nonnegative(),
  sha256: hash,
});
export type PortableArtifact = z.infer<typeof artifact>;

export async function digest(input: Readable, destination?: string) {
  const checksum = createHash('sha256');
  let bytes = 0;
  if (destination) {
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        checksum.update(chunk);
        bytes += chunk.length;
        done(null, chunk);
      },
    });
    await pipeline(
      input,
      meter,
      createWriteStream(destination, { flags: 'wx', mode: 0o600, flush: true }),
    );
  } else {
    for await (const chunk of input) {
      checksum.update(chunk);
      bytes += chunk.length;
    }
  }
  return { bytes, sha256: checksum.digest('hex') };
}

export async function readArtifact(root: string, key: string, dev: number) {
  const segments = key.split('/');
  let folder = root;
  for (const segment of segments.slice(0, -1)) {
    folder = join(folder, segment);
    await inspectDirectory(folder, dev);
  }
  return (
    await openRegularFile(join(root, ...segments), dev)
  ).handle.createReadStream();
}

export async function* readPortableJson(
  root: string,
  dev: number,
  key: string,
  maxLineBytes: number,
  expected?: string,
): AsyncGenerator<unknown> {
  const input = await readArtifact(root, key, dev);
  const checksum = expected ? createHash('sha256') : undefined;
  let chunks: Buffer[] = [];
  let length = 0;
  function collect(part: Buffer) {
    length += part.length;
    if (length > maxLineBytes)
      throw new Error('Registro portable demasiado largo.');
    chunks.push(part);
  }
  function parse(): unknown {
    const value: unknown = JSON.parse(
      Buffer.concat(chunks, length).toString('utf8'),
    );
    chunks = [];
    length = 0;
    return value;
  }
  try {
    for await (const chunk of input) {
      const buffer: Buffer = chunk;
      checksum?.update(buffer);
      let start = 0;
      for (
        let end = buffer.indexOf(10);
        end !== -1;
        end = buffer.indexOf(10, start)
      ) {
        collect(buffer.subarray(start, end));
        yield parse();
        start = end + 1;
      }
      if (start < buffer.length) collect(buffer.subarray(start));
    }
    if (length) yield parse();
    if (checksum && checksum.digest('hex') !== expected)
      throw new Error('El catálogo portable cambió durante la lectura.');
  } finally {
    input.destroy();
  }
}

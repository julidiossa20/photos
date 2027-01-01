import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import { lstat, opendir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { crc32 } from 'node:zlib';
import { openPromise } from 'yauzl';
import { openRegularFile } from '../storage/volume.js';

export const takeoutLimits = {
  parts: 128,
  entries: 50_000,
  totalBytes: 128 * 1024 ** 3,
  entryBytes: 2 * 1024 ** 3,
  jsonBytes: 64 * 1024,
  ratio: 500,
};

export type TakeoutInput = {
  path: string;
  size: number;
  crc?: number;
  modified?: number;
  hash?: string;
  identity?: string;
  open: () => Promise<Readable>;
};
export type TakeoutPart = string | (() => AsyncIterable<TakeoutInput>);

export function takeoutRevision(input: TakeoutInput) {
  return input.hash ?? input.crc ?? input.modified ?? null;
}

function invalidInput() {
  return new Error(
    'La fuente Takeout contiene entradas inválidas o supera los límites.',
  );
}

export function validateTakeoutPath(value: string) {
  const segments = value.replace(/\/$/, '').split('/');
  if (
    value.length > 1024 ||
    /[\\:\0]/.test(value) ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  )
    throw invalidInput();
  return segments;
}

function checkSize(size: number) {
  if (
    !Number.isSafeInteger(size) ||
    size < 0 ||
    size > takeoutLimits.entryBytes
  )
    throw invalidInput();
}

function sourceIdentity(info: Stats) {
  return `${info.dev}:${info.ino}:${info.ctimeMs}:${info.mtimeMs}`;
}

// Removable disks carry indexes, recycle bins and hidden metadata that are not
// part of the library. Skipping them keeps one system folder from blocking a disk.
const systemEntries = new Set([
  'system volume information',
  '$recycle.bin',
  'recycler',
  'lost+found',
  'thumbs.db',
  'desktop.ini',
]);

export function ignoredFolderEntry(name: string) {
  return name.startsWith('.') || systemEntries.has(name.toLowerCase());
}

async function* folderEntries(
  root: string,
  prefix = '',
  depth = 0,
): AsyncGenerator<TakeoutInput> {
  if (depth > 32) throw invalidInput();
  for await (const entry of await opendir(root)) {
    if (ignoredFolderEntry(entry.name)) continue;
    const file = join(root, entry.name);
    const path = prefix + entry.name;
    validateTakeoutPath(path);
    if (entry.isDirectory()) {
      yield* folderEntries(file, `${path}/`, depth + 1);
    } else {
      // Links and devices can point outside the selected source.
      if (!entry.isFile()) continue;
      const info = await lstat(file);
      if (!info.isFile()) continue;
      checkSize(info.size);
      const identity = sourceIdentity(info);
      yield {
        path,
        size: info.size,
        modified: info.mtimeMs,
        identity,
        open: async () => {
          const opened = await openRegularFile(file, info.dev);
          try {
            if (sourceIdentity(await opened.handle.stat()) !== identity)
              throw invalidInput();
            return opened.handle.createReadStream();
          } catch (error) {
            await opened.handle.close();
            throw error;
          }
        },
      };
    }
  }
}

export async function* takeoutInput(
  path: TakeoutPart,
): AsyncGenerator<TakeoutInput> {
  if (typeof path === 'function') {
    yield* path();
    return;
  }
  const source = resolve(path);
  const info = await lstat(source);
  if (info.isDirectory()) {
    const name = basename(source);
    const prefix = /^(?:google fotos|google photos)$/i.test(
      name.normalize('NFKC'),
    )
      ? `${name}/`
      : '';
    yield* folderEntries(source, prefix);
    return;
  }
  if (!info.isFile() || !/\.zip$/i.test(source)) throw invalidInput();
  const zip = await openPromise(source, {
    lazyEntries: true,
    autoClose: false,
    strictFileNames: true,
    validateEntrySizes: true,
  });
  try {
    const identity = sourceIdentity(info);
    if (sourceIdentity(await lstat(source)) !== identity) throw invalidInput();
    if (zip.entryCount > takeoutLimits.entries) throw invalidInput();
    for await (const entry of zip.eachEntry()) {
      validateTakeoutPath(entry.fileName);
      const type = (entry.externalFileAttributes >>> 16) & 0xf000;
      if (entry.fileName.endsWith('/')) {
        if (type !== 0 && type !== 0x4000) throw invalidInput();
        continue;
      }
      if ((type !== 0 && type !== 0x8000) || !entry.canDecodeFileData())
        throw invalidInput();
      const size = entry.uncompressedSize;
      checkSize(size);
      if (size > takeoutLimits.ratio * Math.max(1, entry.compressedSize))
        throw invalidInput();
      yield {
        path: entry.fileName,
        size,
        crc: entry.crc32,
        identity,
        open: () => zip.openReadStreamPromise(entry),
      };
    }
  } finally {
    zip.close();
  }
}

export async function verifiedTakeoutStream(entry: TakeoutInput) {
  const stream = await entry.open();
  return Readable.from(
    (async function* () {
      let length = 0;
      let crc = 0;
      const hash = entry.hash ? createHash('sha256') : undefined;
      for await (const chunk of stream) {
        length += chunk.length;
        if (length > entry.size) throw invalidInput();
        if (entry.crc !== undefined) crc = crc32(chunk, crc);
        hash?.update(chunk);
        yield chunk;
      }
      if (
        length !== entry.size ||
        (entry.crc !== undefined && crc !== entry.crc) ||
        (hash && hash.digest('hex') !== entry.hash)
      )
        throw invalidInput();
    })(),
    { objectMode: false },
  );
}

export async function readTakeoutJson(entry: TakeoutInput) {
  if (entry.size > takeoutLimits.jsonBytes) return null;
  const chunks: Buffer[] = [];
  for await (const chunk of await verifiedTakeoutStream(entry))
    chunks.push(chunk);
  const bytes = Buffer.concat(chunks, entry.size);
  try {
    const body = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    );
    if (body && typeof body === 'object' && !Array.isArray(body))
      return { data: body as Record<string, unknown>, bytes };
  } catch {
    // Keep the original bytes so an invalid sidecar remains recoverable.
  }
  return { data: null, bytes };
}

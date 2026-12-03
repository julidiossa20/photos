import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { link, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { hasCode, StorageError, storageFailure } from './errors.js';
import { detectMediaFormat } from './formats.js';
import {
  checkVolume,
  ensureDirectory,
  inspectDirectory,
  openRegularFile,
  removeTemporary,
  type StorageSettings,
  syncDirectory,
} from './volume.js';

const libraryPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const hashPattern = /^[0-9a-f]{64}$/;

function libraryDirectory(settings: StorageSettings, libraryId: string) {
  if (!libraryPattern.test(libraryId))
    throw new StorageError('INVALID_STORAGE_KEY');
  return join(settings.root, 'originals', libraryId);
}

async function verifyExisting(
  path: string,
  device: number,
  size: number,
  sha256: string,
) {
  const existing = await openRegularFile(path, device);
  try {
    if (existing.size !== size) throw new StorageError('ORIGINAL_CONFLICT');
    const hash = createHash('sha256');
    for await (const chunk of existing.handle.createReadStream({
      autoClose: false,
    }))
      hash.update(chunk);
    if (hash.digest('hex') !== sha256)
      throw new StorageError('ORIGINAL_CONFLICT');
  } finally {
    await existing.handle.close();
  }
}

type SaveOriginal = {
  libraryId: string;
  input: Readable;
  expectedBytes?: number;
  signal?: AbortSignal;
};

export async function saveOriginal(
  settings: StorageSettings,
  { libraryId, input, expectedBytes, signal }: SaveOriginal,
) {
  const library = libraryDirectory(settings, libraryId);
  if (expectedBytes !== undefined) {
    if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 1)
      throw new StorageError('INVALID_MEDIA');
    if (expectedBytes > settings.maxBytes)
      throw new StorageError('MEDIA_TOO_LARGE');
  }
  try {
    const device = await checkVolume(settings);
    signal?.throwIfAborted();
    const temporary = await mkdtemp(join(settings.root, 'temporary', 'write-'));
    const path = join(temporary, 'data');
    try {
      const hash = createHash('sha256');
      let size = 0;
      const measure = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          size += chunk.length;
          if (size > settings.maxBytes)
            return callback(new StorageError('MEDIA_TOO_LARGE'));
          if (expectedBytes !== undefined && size > expectedBytes)
            return callback(new StorageError('INVALID_MEDIA'));
          hash.update(chunk);
          callback(null, chunk);
        },
      });
      await pipeline(
        input,
        measure,
        createWriteStream(path, { flags: 'wx', mode: 0o600 }),
        { signal },
      );
      if (expectedBytes !== undefined && size !== expectedBytes)
        throw new StorageError('INVALID_MEDIA');
      const sha256 = hash.digest('hex');
      const staged = await openRegularFile(path, device, true);
      let mime: Awaited<ReturnType<typeof detectMediaFormat>>;
      try {
        if (staged.size !== size) throw new StorageError('INVALID_MEDIA');
        mime = await detectMediaFormat(staged.handle, size);
        await staged.handle.sync();
      } finally {
        await staged.handle.close();
      }

      if ((await checkVolume(settings)) !== device)
        throw new StorageError('STORAGE_UNAVAILABLE');
      const prefix = sha256.slice(0, 2);
      const directory = join(library, prefix);
      await ensureDirectory(library, device);
      await ensureDirectory(directory, device);
      signal?.throwIfAborted();
      const destination = join(directory, sha256);
      let reused = false;
      try {
        await link(path, destination);
      } catch (error) {
        if (!hasCode(error, 'EEXIST')) throw error;
        await verifyExisting(destination, device, size, sha256);
        reused = true;
      }
      await syncDirectory(directory);
      return {
        key: `originals/${libraryId}/${prefix}/${sha256}`,
        sha256,
        size,
        mime,
        reused,
      };
    } finally {
      await removeTemporary(temporary);
    }
  } catch (error) {
    if (signal?.aborted && error === signal.reason)
      throw new StorageError('STORAGE_ABORTED', error);
    throw storageFailure(error);
  }
}

export async function openOriginal(
  settings: StorageSettings,
  libraryId: string,
  sha256: string,
  range?: { start: number; end: number },
) {
  const library = libraryDirectory(settings, libraryId);
  if (!hashPattern.test(sha256)) throw new StorageError('INVALID_STORAGE_KEY');
  const device = await checkVolume(settings);
  try {
    const directory = join(library, sha256.slice(0, 2));
    await inspectDirectory(library, device);
    await inspectDirectory(directory, device);
    const { handle, size } = await openRegularFile(
      join(directory, sha256),
      device,
    );
    return { size, stream: handle.createReadStream(range) };
  } catch (error) {
    if (hasCode(error, 'ENOENT')) throw new StorageError('ORIGINAL_NOT_FOUND');
    throw storageFailure(error);
  }
}

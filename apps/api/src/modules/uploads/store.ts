import { createHash } from 'node:crypto';
import type { FileHandle } from 'node:fs/promises';
import { open, rm, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { hasCode } from '../storage/errors.js';
import {
  checkVolume,
  ensureDirectory,
  openRegularFile,
  type StorageSettings,
  syncDirectory,
} from '../storage/volume.js';

/** Space left free for originals and derivatives while sessions stage bytes. */
const reserve = 128n * 1024n ** 2n;

/**
 * Sessions share the Takeout staging area (`imports/`). The folder name is not a
 * UUID, so the storage inspection never reports it as an unfinished import.
 */
async function sessionsDirectory(storage: StorageSettings) {
  const device = await checkVolume(storage);
  let directory = storage.root;
  for (const segment of ['imports', 'upload-sessions']) {
    directory = join(directory, segment);
    await ensureDirectory(directory, device);
  }
  return { directory, device };
}

const partName = (id: string) => `${z.uuid().parse(id)}.part`;

async function requireSpace(directory: string, bytes: number) {
  const filesystem = await statfs(directory, { bigint: true });
  if (filesystem.bavail * filesystem.bsize < BigInt(bytes) + reserve)
    throw new HttpError(
      507,
      'STORAGE_FULL',
      'El servidor no tiene espacio suficiente para este archivo.',
    );
}

export async function ensureFreeSpace(storage: StorageSettings, bytes: number) {
  await requireSpace((await sessionsDirectory(storage)).directory, bytes);
}

async function writeAll(handle: FileHandle, buffer: Buffer, position: number) {
  let written = 0;
  while (written < buffer.length) {
    const result = await handle.write(
      buffer,
      written,
      buffer.length - written,
      position + written,
    );
    if (!result.bytesWritten) throw new Error('Escritura incompleta.');
    written += result.bytesWritten;
  }
}

/**
 * Writes one chunk at `offset` and returns the bytes durably stored. Bytes past
 * `offset` left by an interrupted request are discarded first. If the client
 * disconnects, the bytes already received are kept and reported. `lost` means
 * the staged file disappeared and the upload must restart at zero.
 */
export async function appendChunk(
  storage: StorageSettings,
  id: string,
  offset: number,
  length: number,
  input: Readable,
): Promise<{ stored: number; lost?: true; interrupted?: unknown }> {
  const { directory, device } = await sessionsDirectory(storage);
  await requireSpace(directory, length);
  const path = join(directory, partName(id));
  if (offset === 0) {
    try {
      await (await open(path, 'wx', 0o600)).close();
      await syncDirectory(directory);
    } catch (error) {
      if (!hasCode(error, 'EEXIST')) throw error;
    }
  }
  const file = await openRegularFile(path, device, true).catch((error) => {
    if (hasCode(error, 'ENOENT')) return undefined;
    throw error;
  });
  if (!file || file.size < offset) {
    await file?.handle.close();
    return { stored: 0, lost: true };
  }
  let position = offset;
  let interrupted: unknown;
  try {
    if (file.size > offset) await file.handle.truncate(offset);
    try {
      for await (const data of input) {
        const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
        if (position + buffer.length > offset + length)
          throw new HttpError(
            400,
            'UPLOAD_LENGTH_MISMATCH',
            'El fragmento es más largo de lo declarado.',
          );
        await writeAll(file.handle, buffer, position);
        position += buffer.length;
      }
    } catch (error) {
      if (error instanceof HttpError) {
        await file.handle.truncate(offset);
        await file.handle.sync();
        throw error;
      }
      interrupted = error;
    }
    await file.handle.sync();
  } finally {
    await file.handle.close();
  }
  return { stored: position - offset, interrupted };
}

/** Reads the staged file once to confirm its size and compute SHA-256. */
export async function digestStaged(
  storage: StorageSettings,
  id: string,
  size: number,
) {
  const { directory, device } = await sessionsDirectory(storage);
  const file = await openRegularFile(
    join(directory, partName(id)),
    device,
  ).catch((error) => {
    if (hasCode(error, 'ENOENT')) return undefined;
    throw error;
  });
  if (!file) return undefined;
  try {
    if (file.size !== size) return undefined;
    const hash = createHash('sha256');
    for await (const block of file.handle.createReadStream({
      autoClose: false,
    }))
      hash.update(block);
    return hash.digest('hex');
  } finally {
    await file.handle.close();
  }
}

/** Opens the staged file for the regular ingestion pipeline. */
export async function openStaged(storage: StorageSettings, id: string) {
  const { directory, device } = await sessionsDirectory(storage);
  const file = await openRegularFile(join(directory, partName(id)), device);
  return file.handle.createReadStream();
}

export async function removeStaged(storage: StorageSettings, id: string) {
  const { directory } = await sessionsDirectory(storage);
  await rm(join(directory, partName(id)), { force: true });
}

import { createHash } from 'node:crypto';
import { lstat, open, rename, rm, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import type { Request } from 'express';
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

const limit = 16 * 1024 ** 2;
const changed = () =>
  new HttpError(
    409,
    'IMPORT_PART_CHANGED',
    'Vuelve a seleccionar el ZIP original. El contenido no coincide.',
  );

export async function writeArchiveChunk(
  req: Request,
  storage: StorageSettings,
  job: string,
  index: number,
  offset: number,
  size: number,
  chunks: string[],
) {
  const digest = req.get('x-photos-sha256');
  const bytes = Number(req.get('content-length'));
  if (
    !req.is('application/octet-stream') ||
    req.get('content-encoding') ||
    !digest ||
    !/^[a-f0-9]{64}$/.test(digest) ||
    !Number.isSafeInteger(bytes) ||
    bytes < 1 ||
    bytes > limit ||
    offset % limit ||
    offset + bytes > size ||
    (bytes < limit && offset + bytes !== size)
  )
    throw new HttpError(
      422,
      'TAKEOUT_INVALID',
      'Fragmento o tamaño no válido.',
    );
  const ordinal = offset / limit;
  if (
    ordinal > chunks.length ||
    (ordinal < chunks.length && chunks[ordinal] !== digest)
  )
    throw changed();
  const device = await checkVolume(storage);
  let directory = storage.root;
  for (const segment of [
    'imports',
    z.uuid().parse(job),
    'archives',
    String(index),
  ]) {
    directory = join(directory, segment);
    await ensureDirectory(directory, device);
  }
  const filesystem = await statfs(directory, { bigint: true });
  if (filesystem.bavail * filesystem.bsize < BigInt(bytes) + 128n * 1024n ** 2n)
    throw new HttpError(
      507,
      'STORAGE_FULL',
      'Espacio insuficiente para el fragmento.',
    );
  const path = join(directory, 'payload.zip');
  // A crash between publishing the receipt and committing the database can leave a complete ZIP.
  const previous = await openRegularFile(
    join(directory, 'parts.ndjson'),
    device,
  ).catch((error) => {
    if (!hasCode(error, 'ENOENT')) throw error;
  });
  if (previous) {
    try {
      const data = z
        .object({
          hash: z.string().regex(/^[a-f0-9]{64}$/),
          size: z.literal(size),
        })
        .parse(JSON.parse(await previous.handle.readFile('utf8')));
      const target = join(directory, `${data.hash}.zip`);
      const final = await openRegularFile(target, device).catch((error) => {
        if (!hasCode(error, 'ENOENT')) throw error;
      });
      if (final) {
        await final.handle.close();
        if (offset + bytes !== size || ordinal !== chunks.length)
          throw changed();
        const last = createHash('sha256');
        let count = 0;
        for await (const data of req) {
          last.update(data);
          count += data.length;
        }
        if (count !== bytes || last.digest('hex') !== digest) throw changed();
        const saved = await openRegularFile(target, device);
        try {
          const hash = createHash('sha256');
          for await (const block of saved.handle.createReadStream({
            start: offset,
            autoClose: false,
          }))
            hash.update(block);
          if (saved.size !== size || hash.digest('hex') !== digest)
            throw changed();
        } finally {
          await saved.handle.close();
        }
        chunks.push(digest);
        return data.hash;
      }
    } finally {
      await previous.handle.close();
    }
  }
  if (!offset) {
    try {
      const file = await open(path, 'wx', 0o600);
      await file.close();
    } catch (error) {
      if (!hasCode(error, 'EEXIST')) throw error;
    }
  }
  const file = await openRegularFile(path, device, true);
  try {
    if (file.size < offset || (await file.handle.stat()).nlink !== 1)
      throw changed();
    const hash = createHash('sha256');
    let position = offset;
    for await (const data of req) {
      const buffer = Buffer.from(data);
      if (position + buffer.length > offset + bytes) throw changed();
      hash.update(buffer);
      if (ordinal === chunks.length) {
        let written = 0;
        while (written < buffer.length) {
          const result = await file.handle.write(
            buffer,
            written,
            buffer.length - written,
            position + written,
          );
          if (!result.bytesWritten) throw changed();
          written += result.bytesWritten;
        }
      }
      position += buffer.length;
    }
    if (position !== offset + bytes || hash.digest('hex') !== digest)
      throw changed();
    if (ordinal === chunks.length) {
      await file.handle.sync();
      await syncDirectory(directory);
      chunks.push(digest);
    }
    if (position !== size) return;
    if (size > limit) return;
    return await publishArchive(directory, path, file, size, chunks);
  } finally {
    await file.handle.close();
  }
}
export function completePart(item: {
  hash: string | null;
  size: number;
  chunks?: string[];
}) {
  return Boolean(
    item.hash || item.chunks?.length === Math.ceil(item.size / limit),
  );
}

export async function finalizeArchive(
  storage: StorageSettings,
  id: string,
  index: number,
  size: number,
  chunks: string[],
) {
  const device = await checkVolume(storage);
  let directory = storage.root;
  for (const segment of [
    'imports',
    z.uuid().parse(id),
    'archives',
    String(index),
  ]) {
    directory = join(directory, segment);
    const info = await lstat(directory);
    if (!info.isDirectory() || info.dev !== device) throw changed();
  }
  const path = join(directory, 'payload.zip');
  const file = await openRegularFile(path, device).catch((e) => {
    if (!hasCode(e, 'ENOENT')) throw e;
  });
  if (!file) {
    const receipt = await openRegularFile(
      join(directory, 'parts.ndjson'),
      device,
    );
    try {
      if (receipt.size > 512) throw changed();
      return z
        .object({
          hash: z.string().regex(/^[a-f0-9]{64}$/),
          size: z.literal(size),
        })
        .parse(JSON.parse(await receipt.handle.readFile('utf8'))).hash;
    } finally {
      await receipt.handle.close();
    }
  }
  try {
    if (file.size !== size || chunks.length !== Math.ceil(size / limit))
      throw changed();
    return await publishArchive(directory, path, file, size, chunks);
  } finally {
    await file.handle.close();
  }
}
async function publishArchive(
  directory: string,
  path: string,
  file: Awaited<ReturnType<typeof openRegularFile>>,
  size: number,
  chunks: string[],
) {
  const full = createHash('sha256');
  const buffer = Buffer.alloc(1024 ** 2);
  for (let n = 0; n < chunks.length; n++) {
    const block = createHash('sha256');
    const end = Math.min(size, (n + 1) * limit);
    let cursor = n * limit;
    while (cursor < end) {
      const { bytesRead } = await file.handle.read(
        buffer,
        0,
        Math.min(buffer.length, end - cursor),
        cursor,
      );
      if (!bytesRead) throw changed();
      const data = buffer.subarray(0, bytesRead);
      full.update(data);
      block.update(data);
      cursor += bytesRead;
    }
    if (block.digest('hex') !== chunks[n]) throw changed();
  }
  const hashValue = full.digest('hex');
  const name = `${hashValue}.zip`;
  await rm(join(directory, 'chunk-manifest.partial'), { force: true });
  const temp = join(directory, 'chunk-manifest.partial');
  const receipt = await open(temp, 'wx', 0o600);
  try {
    await receipt.writeFile(
      `${JSON.stringify({ name, hash: hashValue, size })}\n`,
    );
    await receipt.sync();
  } finally {
    await receipt.close();
  }
  await rename(
    join(directory, 'chunk-manifest.partial'),
    join(directory, 'parts.ndjson'),
  );
  await rename(path, join(directory, name));
  await syncDirectory(directory);
  return hashValue;
}

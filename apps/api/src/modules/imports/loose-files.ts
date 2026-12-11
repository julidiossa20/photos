import { createHash } from 'node:crypto';
import { lstat, opendir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { registerOriginal } from '../media/catalog.js';
import { openRegularFile, type StorageSettings } from '../storage/volume.js';

async function* paths(root: string, depth = 0): AsyncGenerator<string> {
  const info = await lstat(root);
  if (info.isFile()) {
    yield root;
  } else if (info.isDirectory()) {
    if (depth >= 32)
      throw new Error('La carpeta supera la profundidad permitida.');
    for await (const item of await opendir(root)) {
      if (item.isDirectory() || item.isFile())
        yield* paths(join(root, item.name), depth + 1);
    }
  }
}

export async function importLooseFiles(
  db: DataSource,
  storage: StorageSettings,
  {
    ownerId,
    importedBy,
    batchId,
    inputs,
    signal,
  }: {
    ownerId: string;
    importedBy?: string;
    batchId: string;
    inputs: string[];
    signal?: AbortSignal;
  },
) {
  const owner = z.uuid().parse(ownerId);
  const batch = z.uuid().parse(batchId);
  let completed = 0;
  let failed = 0;
  let unsupported = 0;
  for (const root of inputs) {
    for await (const path of paths(resolve(root))) {
      if (signal?.aborted)
        return { completed, failed, unsupported, cancelled: true };
      if (completed + failed + unsupported >= 50_000)
        throw new Error('El lote supera el límite de archivos.');
      if (!/\.(?:jpe?g|png|mp4)$/i.test(path)) {
        unsupported++;
        continue;
      }
      try {
        const info = await lstat(path);
        const original = await openRegularFile(path, info.dev);
        const stream = original.handle.createReadStream();
        try {
          await registerOriginal(db, storage, {
            ownerId: owner,
            importedBy,
            sourceKey: `loose:${batch}:${createHash('sha256').update(path).digest('hex')}`,
            originalName: basename(path),
            input: stream,
            expectedBytes: original.size,
            signal,
          });
          completed++;
        } finally {
          stream.destroy();
        }
      } catch {
        if (!signal?.aborted) failed++;
      }
    }
  }
  return {
    completed,
    failed,
    unsupported,
    cancelled: signal?.aborted ?? false,
  };
}

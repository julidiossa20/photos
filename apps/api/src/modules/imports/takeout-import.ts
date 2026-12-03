import { createHash } from 'node:crypto';
import { link, mkdtemp, open } from 'node:fs/promises';
import { join } from 'node:path';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { registerOriginal } from '../media/catalog.js';
import { hasCode } from '../storage/errors.js';
import {
  checkVolume,
  ensureDirectory,
  openRegularFile,
  removeTemporary,
  type StorageSettings,
  syncDirectory,
} from '../storage/volume.js';
import {
  type TakeoutPart,
  takeoutInput,
  takeoutRevision,
  verifiedTakeoutStream,
} from './takeout-input.js';
import { planTakeout } from './takeout-inventory.js';

const id = z.uuid();
const hash = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');
const key = (part: number, path: string) => `${part}:${path}`;

async function preserveJson(
  storage: StorageSettings,
  owner: string,
  job: string,
  documents: Map<string, { bytes: Buffer }>,
) {
  const keys = new Map<string, string>();
  const device = await checkVolume(storage);
  const root = join(storage.root, 'sources');
  const ownerDirectory = join(root, owner);
  const directory = join(ownerDirectory, job);
  for (const path of [root, ownerDirectory, directory])
    await ensureDirectory(path, device);
  for (const [source, { bytes }] of documents) {
    const name = `${hash(source)}.json`;
    const destination = join(directory, name);
    const temporary = await mkdtemp(join(storage.root, 'temporary', 'write-'));
    const file = join(temporary, 'data');
    try {
      const handle = await open(file, 'wx', 0o600);
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
      try {
        await link(file, destination);
      } catch (error) {
        if (!hasCode(error, 'EEXIST')) throw error;
        const existing = await openRegularFile(destination, device);
        try {
          if (
            existing.size !== bytes.length ||
            !(await existing.handle.readFile()).equals(bytes)
          )
            throw new Error('El JSON de origen no coincide con el lote.');
        } finally {
          await existing.handle.close();
        }
      }
      keys.set(source, `sources/${owner}/${job}/${name}`);
    } finally {
      await removeTemporary(temporary);
    }
  }
  await syncDirectory(directory);
  return keys;
}

export async function importTakeout(
  db: DataSource,
  storage: StorageSettings,
  input: {
    ownerId: string;
    jobId: string;
    parts: TakeoutPart[];
    signal?: AbortSignal;
  },
) {
  const owner = id.parse(input.ownerId);
  const job = id.parse(input.jobId);
  const { parts, signal } = input;
  const plan = await planTakeout(parts, true, signal);
  if (!plan.media.length)
    throw new Error('El lote no contiene originales compatibles.');
  const fingerprint = hash(
    JSON.stringify([
      plan.summary.parts,
      plan.media
        .map((item) => [key(item.part, item.path), item.size, item.revision])
        .sort(),
      [...plan.documents]
        .map(([source, doc]) => [source, hash(doc.bytes)])
        .sort(),
    ]),
  );
  const lock = db.createQueryRunner();
  await lock.connect();
  try {
    const token = `${owner}:${job}`;
    const locks: { acquired: boolean }[] = await lock.query(
      'SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired',
      [token],
    );
    if (!locks[0]?.acquired) throw new Error('El lote ya se está ejecutando.');
    try {
      await db.query(
        `
        INSERT INTO import_jobs (id, owner_id, fingerprint, status, summary)
        VALUES ($1, $2, $3, 'running', $4) ON CONFLICT (id) DO NOTHING
      `,
        [job, owner, fingerprint, plan.summary],
      );
      const jobs: { fingerprint: string }[] = await db.query(
        'SELECT fingerprint FROM import_jobs WHERE id = $1 AND owner_id = $2',
        [job, owner],
      );
      if (jobs[0]?.fingerprint !== fingerprint)
        throw new Error('El lote y las fuentes no coinciden.');
      await db.query(
        "UPDATE import_jobs SET status = 'running', updated_at = now() WHERE id = $1 AND owner_id = $2",
        [job, owner],
      );
      let status = 'failed';
      try {
        const sidecarKeys = await preserveJson(
          storage,
          owner,
          job,
          plan.documents,
        );
        const existing: { part: number; source_path: string }[] =
          await db.query(
            "SELECT part, source_path FROM import_entries WHERE owner_id = $1 AND job_id = $2 AND status = 'finished'",
            [owner, job],
          );
        const completed = new Set(
          existing.map((entry) => key(entry.part, entry.source_path)),
        );
        const needed = new Map(
          plan.media
            .filter((item) => !completed.has(key(item.part, item.path)))
            .map((item) => [key(item.part, item.path), item]),
        );
        let failed = 0;
        for (const [part, path] of parts.entries()) {
          if (!needed.size || signal?.aborted) break;
          for await (const source of takeoutInput(path)) {
            if (signal?.aborted) break;
            const sourceId = key(part, source.path);
            const item = needed.get(sourceId);
            if (!item) continue;
            if (
              item.size !== source.size ||
              item.revision !== takeoutRevision(source)
            )
              throw new Error('La fuente cambió después del inventario.');
            needed.delete(sourceId);
            const sidecar = plan.associations.get(item);
            const documentId = sidecar ? key(sidecar.part, sidecar.path) : null;
            const parameters = [owner, job, part, item.path];
            await db.query(
              `
              INSERT INTO import_entries (owner_id, job_id, part, source_path, sidecar_key, status)
              VALUES ($1, $2, $3, $4, $5, 'pending') ON CONFLICT DO NOTHING
            `,
              [...parameters, documentId ? sidecarKeys.get(documentId) : null],
            );
            const stream = await verifiedTakeoutStream(source);
            try {
              const { id: mediaId } = await registerOriginal(db, storage, {
                ownerId: owner,
                sourceKey: `takeout:${job}:${hash(sourceId)}`,
                originalName: item.name,
                input: stream,
                expectedBytes: source.size,
                signal,
                takeout: documentId
                  ? plan.documents.get(documentId)?.data
                  : undefined,
              });
              await db.query(
                `UPDATE import_entries SET media_id = $5, status = 'finished'
                WHERE owner_id = $1 AND job_id = $2 AND part = $3 AND source_path = $4`,
                [...parameters, mediaId],
              );
              completed.add(sourceId);
            } catch {
              if (!signal?.aborted) {
                failed++;
                await db.query(
                  `UPDATE import_entries SET status = 'failed'
                  WHERE owner_id = $1 AND job_id = $2 AND part = $3 AND source_path = $4`,
                  parameters,
                );
              }
            } finally {
              stream.destroy();
            }
          }
        }
        if (needed.size && !signal?.aborted)
          throw new Error('Faltan entradas del inventario.');
        status = signal?.aborted ? 'cancelled' : failed ? 'failed' : 'finished';
        return {
          jobId: job,
          status,
          completed: completed.size,
          failed,
          total: plan.media.length,
        };
      } finally {
        await db.query(
          'UPDATE import_jobs SET status = $3, updated_at = now() WHERE id = $1 AND owner_id = $2',
          [job, owner, status],
        );
      }
    } finally {
      await lock.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [
        token,
      ]);
    }
  } finally {
    await lock.release();
  }
}

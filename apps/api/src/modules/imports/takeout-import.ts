import { createHash } from 'node:crypto';
import { link, mkdtemp, open } from 'node:fs/promises';
import { join } from 'node:path';
import type { DataSource, QueryRunner } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { registerOriginal } from '../media/catalog.js';
import { MetadataError } from '../metadata/extract.js';
import { hasCode, StorageError } from '../storage/errors.js';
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
import { inventoryRevision, planTakeout } from './takeout-inventory.js';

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
    importedBy?: string;
    jobId: string;
    parts: TakeoutPart[];
    signal?: AbortSignal;
    runner?: QueryRunner;
    shouldCancel?: () => Promise<boolean>;
    albumIds?: string[];
    tagIds?: string[];
    groupAlbums?: Record<string, string>;
    revision?: string;
  },
) {
  const owner = id.parse(input.ownerId);
  const job = id.parse(input.jobId);
  const { parts, signal } = input;
  const plan = await planTakeout(parts, true, signal);
  if (input.revision && inventoryRevision(plan) !== input.revision)
    throw new Error(
      'Las fuentes cambiaron después de analizar la importación.',
    );
  if (!plan.media.length && !input.revision)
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
  const lock = input.runner ?? db.createQueryRunner();
  await lock.connect();
  const sql = lock.manager;
  const cancelled = async () =>
    Boolean(signal?.aborted || (await input.shouldCancel?.()));
  try {
    const token = `${owner}:${job}`;
    const locks: { acquired: boolean }[] = await lock.query(
      'SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired',
      [token],
    );
    if (!locks[0]?.acquired) throw new Error('El lote ya se está ejecutando.');
    try {
      await sql.query(
        `
        INSERT INTO import_jobs (id, owner_id, fingerprint, status, summary, imported_by)
        VALUES ($1, $2, $3, 'running', $4, COALESCE($5::uuid, family_scope.actor())) ON CONFLICT (id) DO UPDATE
          SET fingerprint = EXCLUDED.fingerprint, summary = EXCLUDED.summary
          WHERE import_jobs.owner_id = EXCLUDED.owner_id AND import_jobs.fingerprint IS NULL
      `,
        [job, owner, fingerprint, plan.summary, input.importedBy ?? null],
      );
      const jobs: { fingerprint: string }[] = await sql.query(
        'SELECT fingerprint FROM import_jobs WHERE id = $1 AND owner_id = $2',
        [job, owner],
      );
      if (jobs[0]?.fingerprint !== fingerprint)
        throw new Error('El lote y las fuentes no coinciden.');
      await sql.query(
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
        for (let offset = 0; offset < plan.media.length; offset += 500) {
          const entries = plan.media.slice(offset, offset + 500).map((item) => {
            const sidecar = plan.associations.get(item);
            return {
              part: item.part,
              path: item.path,
              sidecar: sidecar
                ? sidecarKeys.get(key(sidecar.part, sidecar.path))
                : null,
            };
          });
          await sql.query(
            `INSERT INTO import_entries (owner_id, job_id, part, source_path, sidecar_key, status)
              SELECT $1, $2, entry.part, entry.path, entry.sidecar, 'pending'
              FROM jsonb_to_recordset($3::jsonb) AS entry(part integer, path text, sidecar text)
              ON CONFLICT DO NOTHING`,
            [owner, job, JSON.stringify(entries)],
          );
        }
        for (let offset = 0; offset < plan.inventory.length; offset += 500) {
          const entries = plan.inventory
            .slice(offset, offset + 500)
            .map((item) => ({
              part: item.part,
              path: item.path,
              entry_kind: item.entryKind,
              result: item.result,
              status: item.entryKind === 'media' ? 'pending' : 'finished',
            }));
          await sql.query(
            `INSERT INTO import_entries
                (owner_id, job_id, part, source_path, status, entry_kind, result)
              SELECT $1, $2, entry.part, entry.path, entry.status,
                     entry.entry_kind, entry.result
              FROM jsonb_to_recordset($3::jsonb) AS entry(
                part integer, path text, entry_kind text, result text, status text)
              ON CONFLICT DO NOTHING`,
            [owner, job, JSON.stringify(entries)],
          );
        }
        const existing: { part: number; source_path: string }[] =
          await sql.query(
            `SELECT part, source_path FROM import_entries WHERE owner_id = $1 AND job_id = $2
              AND status = 'finished' AND entry_kind = 'media' AND error_code IS NULL`,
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
          if (!needed.size || (await cancelled())) break;
          for await (const source of takeoutInput(path)) {
            const sourceId = key(part, source.path);
            const item = needed.get(sourceId);
            if (!item) continue;
            if (await cancelled()) break;
            if (
              item.size !== source.size ||
              item.revision !== takeoutRevision(source) ||
              item.identity !== source.identity
            )
              throw new Error('La fuente cambió después del inventario.');
            needed.delete(sourceId);
            const sidecar = plan.associations.get(item);
            const documentId = sidecar ? key(sidecar.part, sidecar.path) : null;
            const parameters = [owner, job, part, item.path];
            try {
              const stream = await verifiedTakeoutStream(source);
              try {
                const { id: mediaId, reused } = await registerOriginal(
                  sql,
                  storage,
                  {
                    ownerId: owner,
                    importedBy: input.importedBy,
                    sourceKey: `takeout:${job}:${hash(sourceId)}`,
                    originalName: item.name,
                    input: stream,
                    expectedBytes: source.size,
                    signal,
                    takeout: documentId
                      ? plan.documents.get(documentId)?.data
                      : undefined,
                  },
                );
                const album =
                  input.groupAlbums &&
                  Object.hasOwn(input.groupAlbums, item.directory)
                    ? input.groupAlbums[item.directory]
                    : undefined;
                const destinations = album ? [album] : input.albumIds;
                const organizationPending = Boolean(
                  destinations?.length || input.tagIds?.length,
                );
                await sql.query(
                  `UPDATE import_entries SET media_id = $5, status = 'finished',
                    entry_kind = 'media', result = $6, error_code = $7
                  WHERE owner_id = $1 AND job_id = $2 AND part = $3 AND source_path = $4`,
                  [
                    ...parameters,
                    mediaId,
                    reused ? 'verified' : 'conserved',
                    organizationPending ? 'IMPORT_DESTINATION_PENDING' : null,
                  ],
                );
                try {
                  if (organizationPending) {
                    await sql.transaction(async (manager) => {
                      if (destinations?.length)
                        await manager.query(
                          `INSERT INTO album_media (owner_id, album_id, media_id)
                      SELECT $1, album_id, $2
                      FROM unnest($3::uuid[]) AS album_id
                      ON CONFLICT DO NOTHING`,
                          [owner, mediaId, destinations],
                        );
                      if (input.tagIds?.length)
                        await manager.query(
                          `INSERT INTO media_tag_memberships (owner_id, media_id, tag_id)
                      SELECT $1, $2, tag_id
                      FROM unnest($3::uuid[]) AS tag_id
                      ON CONFLICT DO NOTHING`,
                          [owner, mediaId, input.tagIds],
                        );
                      await manager.query(
                        `UPDATE import_entries SET error_code = NULL
                          WHERE owner_id = $1 AND job_id = $2 AND part = $3 AND source_path = $4`,
                        parameters,
                      );
                    });
                  }
                } catch {
                  failed++;
                  await sql.query(
                    `UPDATE import_entries SET error_code = 'IMPORT_DESTINATION_FAILED'
                      WHERE owner_id = $1 AND job_id = $2 AND part = $3 AND source_path = $4`,
                    parameters,
                  );
                }
                completed.add(sourceId);
              } finally {
                stream.destroy();
              }
            } catch (error) {
              if (!(await cancelled())) {
                failed++;
                const code =
                  error instanceof StorageError ||
                  error instanceof HttpError ||
                  error instanceof MetadataError
                    ? error.code
                    : 'IMPORT_FILE_FAILED';
                await sql.query(
                  `UPDATE import_entries SET status = 'failed',
                    entry_kind = CASE WHEN $6 THEN 'damaged' ELSE entry_kind END,
                    result = CASE WHEN $6 THEN 'damaged' ELSE 'failed' END,
                    error_code = $5
                  WHERE owner_id = $1 AND job_id = $2 AND part = $3 AND source_path = $4`,
                  [
                    ...parameters,
                    code,
                    error instanceof MetadataError ||
                      code === 'MEDIA_FORMAT_UNSUPPORTED',
                  ],
                );
              }
            }
          }
        }
        const stopped = await cancelled();
        if (stopped)
          await sql.query(
            `UPDATE import_entries
              SET status = 'failed', entry_kind = 'cancelled', result = 'cancelled'
              WHERE owner_id = $1 AND job_id = $2 AND status = 'pending'`,
            [owner, job],
          );
        if (needed.size && !stopped)
          throw new Error('Faltan entradas del inventario.');
        status = stopped ? 'cancelled' : failed ? 'failed' : 'finished';
        return {
          jobId: job,
          status,
          completed: completed.size,
          failed,
          total: plan.media.length,
        };
      } finally {
        await sql.query(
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
    if (!input.runner) await lock.release();
  }
}

import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { QueryRunner } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { StorageSettings } from '../storage/volume.js';
import { folderSlices } from './folder-slices.js';
import {
  receiveTakeoutArchives,
  stagedTakeoutArchives,
} from './folder-upload.js';
import { type TakeoutPart, takeoutLimits } from './takeout-input.js';

const hash = z.string().regex(/^[0-9a-f]{64}$/);
const part = z.strictObject({
  folder: z.literal(true).optional(),
  name: z
    .string()
    .max(255)
    .regex(/^[^/\\\p{Cc}]+\.zip$/iu),
  size: z.number().int().min(1).max(takeoutLimits.totalBytes),
});
export const archiveManifest = z
  .array(part)
  .min(1)
  .max(takeoutLimits.parts)
  .refine(
    (parts) =>
      parts.reduce((bytes, item) => bytes + item.size, 0) <=
        takeoutLimits.totalBytes &&
      new Set(parts.map(({ name }) => name)).size === parts.length,
  );
export const archivePreparation = z.object({
  phase: z.enum(['preparing', 'confirmed']),
  reserved: z.number().int().nonnegative(),
  parts: z.array(
    part.extend({
      hash: hash.nullable(),
      chunks: z.array(hash).max(8192).optional(),
    }),
  ),
  revision: hash.optional(),
});
type Preparation = z.infer<typeof archivePreparation>;

const preparationRequired = () =>
  new HttpError(
    409,
    'IMPORT_PREPARATION_REQUIRED',
    'Primero completa el envío de las partes y revisa el contenido.',
  );
const preparationNotFound = () =>
  new HttpError(404, 'IMPORT_NOT_FOUND', 'No se encontró la preparación.');

export async function beginArchivePreparation(
  runner: QueryRunner,
  owner: string,
  parts: z.infer<typeof archiveManifest>,
) {
  const bytes = parts.reduce((size, item) => size + item.size, 0);
  await checkPreparationBudget(runner, owner, bytes);
  const id = randomUUID();
  const preparation: Preparation = {
    phase: 'preparing',
    reserved: bytes,
    parts: parts.map((item) => ({ ...item, hash: null })),
  };
  await runner.query(
    `INSERT INTO import_jobs (id, owner_id, status, summary, web_source, preparation_expires_at)
     VALUES ($1, $2, 'failed', '{}', $3, now() + interval '48 hours')`,
    [id, owner, { kind: 'archive', preparation }],
  );
  return id;
}

export async function checkPreparationBudget(
  runner: QueryRunner,
  owner: string,
  bytes: number,
  exclude?: string,
) {
  const [budget]: { total: string; own: string; pending: number }[] =
    await runner.query(
      `SELECT COALESCE(sum(bytes), 0)::text AS total,
       COALESCE(sum(bytes) FILTER (WHERE owner_id = $1), 0)::text AS own,
       count(*) FILTER (WHERE owner_id = $1 AND pending)::integer AS pending
       FROM (
         SELECT owner_id, COALESCE((web_source->'preparation'->>'reserved')::bigint,
           (web_source->>'reserved')::bigint, 0) AS bytes,
           (web_source->'preparation'->>'phase' = 'preparing' OR web_source->>'staging' = 'true') AS pending
         FROM import_jobs WHERE web_source IS NOT NULL AND ($2::uuid IS NULL OR id<>$2)
       ) reservations`,
      [owner, exclude ?? null],
    );
  if (
    !budget ||
    budget.pending >= 20 ||
    BigInt(budget.total) + BigInt(bytes) >
      BigInt(takeoutLimits.totalBytes) * 2n ||
    BigInt(budget.own) + BigInt(bytes) > BigInt(takeoutLimits.totalBytes)
  )
    throw new HttpError(
      507,
      'IMPORT_TEMPORARY_QUOTA',
      'No hay espacio reservado para otra preparación. Revisa las importaciones pendientes.',
    );
}

export async function pendingArchive(
  runner: QueryRunner,
  owner: string,
  id: string,
) {
  const [row]: { plan: unknown }[] = await runner.query(
    `SELECT web_source->'preparation' AS plan FROM import_jobs
     WHERE owner_id = $1 AND id = $2 AND preparation_expires_at > now() AND web_source->'preparation'->>'phase' = 'preparing'`,
    [owner, id],
  );
  if (!row) throw preparationNotFound();
  return archivePreparation.parse(row.plan);
}

export async function saveArchivePreparation(
  runner: QueryRunner,
  owner: string,
  id: string,
  preparation: Preparation,
) {
  await runner.query(
    `UPDATE import_jobs SET web_source = jsonb_set(web_source, '{preparation}', $3),
      preparation_expires_at = now() + interval '48 hours', updated_at = now() WHERE owner_id = $1 AND id = $2`,
    [owner, id, JSON.stringify(preparation)],
  );
}

export async function receivePreparedPart(
  req: Request,
  storage: StorageSettings,
  runner: QueryRunner,
  owner: string,
  id: string,
  index: number,
) {
  const preparation = await pendingArchive(runner, owner, id);
  const part = preparation.parts[index];
  if (!part) throw preparationNotFound();
  if (part.hash) return;
  if (part.chunks?.length) throw preparationRequired();
  const [received] = await receiveTakeoutArchives(req, storage, id, {
    index,
    size: part.size,
  });
  if (!received) throw preparationRequired();
  part.hash = received;
  await saveArchivePreparation(runner, owner, id, preparation);
}

export async function preparedArchivePaths(
  storage: StorageSettings,
  id: string,
  preparation: Preparation,
  maxFileSize = storage.maxBytes,
) {
  const paths: TakeoutPart[] = [];
  for (const [index, { hash, size }] of preparation.parts.entries()) {
    if (!hash) throw preparationRequired();
    const [path] = await stagedTakeoutArchives(storage, id, {
      index,
      hash,
      size,
    });
    if (!path) throw preparationRequired();
    paths.push(
      preparation.parts[index]?.folder
        ? await folderSlices(storage, path, size, maxFileSize)
        : path,
    );
  }
  return paths;
}

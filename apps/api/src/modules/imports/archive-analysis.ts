import type { DataSource, QueryRunner } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import { readLimits } from '../storage/upload-limits.js';
import type { StorageSettings } from '../storage/volume.js';
import { completePart, finalizeArchive } from './archive-chunk.js';
import {
  pendingArchive,
  preparedArchivePaths,
  saveArchivePreparation,
} from './archive-preparation.js';
import { discardTakeoutArchives } from './folder-upload.js';
import { importGroups } from './import-destinations.js';
import type { TakeoutPart } from './takeout-input.js';
import { inventoryRevision, planTakeout } from './takeout-inventory.js';
import {
  acquireWebImport,
  hasImportLock,
  importNotFound,
  releaseWebImport,
} from './web-jobs.js';
export async function inspect(parts: TakeoutPart[]) {
  return planTakeout(parts, true)
    .then((plan) => {
      const groups = importGroups(plan.media);
      return {
        ...plan.summary,
        revision: inventoryRevision(plan),
        groups: groups.length <= 100 ? groups : [],
        groupCount: groups.length,
      };
    })
    .catch(() => {
      throw new HttpError(
        422,
        'TAKEOUT_INVALID',
        'Revisa que la carpeta o el ZIP conserve su contenido original.',
      );
    });
}

export async function analysisState(db: DataSource, owner: string, id: string) {
  const [row] = await db.query(
    `SELECT web_source->>'analysis' AS phase,
 CASE WHEN web_source->>'analysis'='ready' THEN summary ELSE NULL END AS preview
 FROM import_jobs WHERE owner_id=$1 AND id=$2 AND web_source->'preparation'->>'phase'='preparing'
 AND preparation_expires_at>now()`,
    [owner, id],
  );
  if (!row) throw importNotFound();
  return { phase: row.phase ?? 'uploading', preview: row.preview };
}
export async function requestAnalysis(
  runner: QueryRunner,
  owner: string,
  id: string,
  preparation: Awaited<ReturnType<typeof pendingArchive>>,
) {
  if (!preparation.parts.every(completePart))
    throw new HttpError(
      409,
      'IMPORT_PREPARATION_REQUIRED',
      'Completa todas las partes antes del análisis.',
    );
  await runner.query(
    `UPDATE import_jobs SET web_source=jsonb_set(web_source,'{analysis}','"queued"'),updated_at=now(),
 preparation_expires_at=now()+interval '48 hours',web_worker_pid=NULL
 WHERE owner_id=$1 AND id=$2 AND web_source->>'analysis' IS DISTINCT FROM 'ready'`,
    [owner, id],
  );
}
// Only remove temporary copies that never reached confirmation. Under the same
// lock as chunk receipts, an interrupted cleanup is safe to retry.
export async function expireStagedArchive(
  db: DataSource,
  storage: StorageSettings,
) {
  const query = `SELECT id FROM import_jobs job WHERE web_source->'preparation'->>'phase'='preparing'
 AND web_source->>'kind'='archive' AND preparation_expires_at<=now() AND NOT ${hasImportLock}
 ORDER BY preparation_expires_at,id LIMIT 1`;
  if (!(await db.query(query)).length) return false;
  const runner = await acquireWebImport(db);
  try {
    const [entry] = await runner.query(query);
    if (!entry) return false;
    await discardTakeoutArchives(storage, entry.id);
    await runner.query(
      `UPDATE import_jobs SET web_source=NULL, preparation_expires_at=NULL, web_worker_pid=NULL,
 status='cancelled', summary='{}', updated_at=now() WHERE id=$1 AND web_source->'preparation'->>'phase'='preparing' AND preparation_expires_at<=now()`,
      [entry.id],
    );
    return true;
  } finally {
    await releaseWebImport(runner);
  }
}
export async function processArchiveAnalysis(
  db: DataSource,
  storage: StorageSettings,
) {
  const query = `SELECT owner_id AS owner,id FROM import_jobs job WHERE web_source->'preparation'->>'phase'='preparing'
 AND preparation_expires_at>now() AND web_source->>'analysis' IN ('queued','checking')
 AND NOT ${hasImportLock} ORDER BY updated_at,id LIMIT 1`;
  if (!(await db.query(query)).length) return false;
  const runner = await acquireWebImport(db).catch((error) => {
    if (error instanceof HttpError && error.code === 'TAKEOUT_BUSY') return;
    throw error;
  });
  if (!runner) return false;
  try {
    const [row]: { owner: string; id: string }[] = await runner.query(query);
    if (!row) return false;
    const { owner, id } = row;
    await runner.query(
      `UPDATE import_jobs SET web_worker_pid=pg_backend_pid(),web_source=jsonb_set(web_source,'{analysis}','"checking"'),updated_at=now() WHERE owner_id=$1 AND id=$2`,
      [owner, id],
    );
    try {
      const preparation = await pendingArchive(runner, owner, id);
      for (const [index, part] of preparation.parts.entries()) {
        if (!part.hash && part.chunks) {
          part.hash = await finalizeArchive(
            storage,
            id,
            index,
            part.size,
            part.chunks,
          );
          await saveArchivePreparation(runner, owner, id, preparation);
        }
      }
      const maximum = Math.min(
        storage.maxBytes,
        ((await readLimits(runner.manager)).media ?? 2048) * 1024 ** 2,
      );
      const result = await inspect(
        await preparedArchivePaths(storage, id, preparation, maximum),
      );
      preparation.revision = result.revision;
      await runner.manager.transaction(async () => {
        await saveArchivePreparation(runner, owner, id, preparation);
        await runner.query(
          `UPDATE import_jobs SET web_worker_pid=NULL,summary=$3,web_source=jsonb_set(web_source,'{analysis}','"ready"') WHERE owner_id=$1 AND id=$2`,
          [owner, id, result],
        );
      });
    } catch {
      await runner.query(
        `UPDATE import_jobs SET web_worker_pid=NULL,web_source=jsonb_set(web_source,'{analysis}','"failed"'),updated_at=now() WHERE owner_id=$1 AND id=$2`,
        [owner, id],
      );
    }
    return true;
  } finally {
    await releaseWebImport(runner);
  }
}

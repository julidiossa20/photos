import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { openOriginal } from '../storage/originals.js';
import {
  checkVolume,
  ensureDirectory,
  inspectDirectory,
  openRegularFile,
  type StorageSettings,
} from '../storage/volume.js';

type Job = {
  id: string;
  owner: string;
  sha256: string;
  mime: string;
  ticket: string;
};
const receipt = z.strictObject({
  status: z.enum(['ready', 'failed']),
  pageCount: z.number().int().min(1).max(100).nullable(),
  content: z.string().max(128 * 1024),
  textStatus: z
    .enum(['unknown', 'complete', 'partial', 'unavailable'])
    .optional(),
  totalPages: z.number().int().positive().max(2147483647).optional(),
});

async function update(
  db: DataSource,
  job: Job,
  result: z.infer<typeof receipt>,
) {
  await db.query(
    `UPDATE public.document_processing SET status=$3,page_count=$4,content=$5,ticket=NULL,queued_at=NULL,
      text_status=$6,total_pages=$7
      WHERE document_id=$1 AND ticket=$2 AND status='queued'`,
    [
      job.id,
      job.ticket,
      result.status,
      result.pageCount,
      result.content.replaceAll('\0', ''),
      result.textStatus ?? 'unknown',
      result.totalPages ?? null,
    ],
  );
}

async function accept(
  db: DataSource,
  storage: StorageSettings,
  spool: string,
  job: Job,
) {
  const root = join(spool, job.ticket);
  const device = (await inspectDirectory(spool)).dev;
  let result: z.infer<typeof receipt>;
  try {
    const resultPath = join(root, 'result.json');
    await inspectDirectory(root, device);
    const file = await openRegularFile(resultPath, device);
    try {
      if (file.size > 512 * 1024) throw new Error('Invalid receipt');
      result = receipt.parse(JSON.parse(await file.handle.readFile('utf8')));
    } finally {
      await file.handle.close();
    }
  } catch (failure) {
    if (
      failure instanceof Error &&
      'code' in failure &&
      failure.code === 'ENOENT'
    )
      return;
    result = { status: 'failed', content: '', pageCount: null };
  }
  try {
    if (
      result.status === 'ready' &&
      result.pageCount &&
      !job.mime.startsWith('image/')
    ) {
      const mediaDevice = await checkVolume(storage);
      const parent = join(storage.root, 'document-previews');
      const owner = join(parent, job.owner);
      const destination = join(owner, job.id);
      for (const directory of [parent, owner, destination])
        await ensureDirectory(directory, mediaDevice);
      for (let page = 1; page <= result.pageCount; page++) {
        const source = await openRegularFile(join(root, `${page}.png`), device);
        const temporary = join(destination, `${job.ticket}-${page}.tmp`);
        try {
          const signature = Buffer.alloc(24);
          await source.handle.read(signature, 0, signature.length, 0);
          if (
            source.size < 45 ||
            source.size > 12 * 1024 ** 2 ||
            signature.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
            signature.readUInt32BE(16) > 2200 ||
            signature.readUInt32BE(20) > 2200
          )
            throw new Error('Invalid page');
          await pipeline(
            source.handle.createReadStream({ start: 0, autoClose: false }),
            createWriteStream(temporary, { flags: 'wx', mode: 0o600 }),
          );
          await rename(temporary, join(destination, `${page}.png`));
        } finally {
          await source.handle.close();
          await rm(temporary, { force: true });
        }
      }
    }
    await update(db, job, result);
  } catch {
    await update(db, job, { status: 'failed', content: '', pageCount: null });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export async function processDocuments(
  db: DataSource,
  storage: StorageSettings,
  spool: string,
) {
  const queued: Job[] = await db.query(
    `SELECT item.id,item.owner_id AS owner,item.sha256,item.mime,job.ticket
      FROM public.document_processing job JOIN public.documents item ON item.id=job.document_id
      WHERE job.status='queued'`,
  );
  for (const job of queued) await accept(db, storage, spool, job);
  const expired: { ticket: string }[] = await db.query(`
    WITH overdue AS (
      SELECT document_id,ticket FROM public.document_processing
      WHERE status='queued' AND queued_at < now() - interval '20 minutes' FOR UPDATE
    ), cleared AS (
      UPDATE public.document_processing job SET status='failed',ticket=NULL,queued_at=NULL
      FROM overdue WHERE job.document_id=overdue.document_id RETURNING overdue.ticket
    ) SELECT ticket FROM cleared
  `);
  for (const { ticket } of expired) {
    await rm(join(spool, ticket), { recursive: true, force: true });
    await rm(join(spool, `stage-${ticket}`), { recursive: true, force: true });
  }
  const ticket = randomUUID();
  const [job]: Job[] = await db.transaction(async (manager) => {
    await manager.query('SELECT pg_advisory_xact_lock(142318)');
    return manager.query(
      `WITH next AS (
        SELECT processing.document_id FROM public.document_processing processing
        JOIN public.documents item ON item.id=processing.document_id
        WHERE processing.status='pending' AND item.state<>'rejected' AND item.trashed_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM public.document_processing WHERE status='queued')
        ORDER BY item.created_at,processing.document_id LIMIT 1 FOR UPDATE OF processing SKIP LOCKED
      ), claimed AS (
      UPDATE public.document_processing processing SET status='queued',ticket=$1,queued_at=now()
      FROM next, public.documents item
      WHERE processing.document_id=next.document_id AND item.id=next.document_id
      RETURNING item.id,item.owner_id AS owner,item.sha256,item.mime,processing.ticket
      ) SELECT * FROM claimed`,
      [ticket],
    );
  });
  if (!job) return;
  const temporary = join(spool, `stage-${ticket}`);
  try {
    await mkdir(temporary, { mode: 0o700 });
    const original = await openOriginal(storage, job.owner, job.sha256);
    await pipeline(
      original.stream,
      createWriteStream(join(temporary, 'source'), {
        flags: 'wx',
        mode: 0o600,
      }),
    );
    await writeFile(
      join(temporary, 'input.json'),
      JSON.stringify({ mime: job.mime }),
      { flag: 'wx', mode: 0o600 },
    );
    await rename(temporary, join(spool, ticket));
  } catch {
    await rm(temporary, { recursive: true, force: true });
    await update(db, job, { status: 'failed', content: '', pageCount: null });
  }
}

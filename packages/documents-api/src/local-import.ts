import { createHash, randomUUID } from 'node:crypto';
import { unsupportedDocumentMessage } from '@photos/shared';
import type { Router } from 'express';
import { z } from 'zod';
import { folderName, name, uuid } from './schemas.js';
import type { DocumentServices } from './service.js';
import type { DocumentsDependencies, LocalImportEntry } from './types.js';
import { createIngest } from './upload.js';

export type LocalImportStatus =
  | 'scanning'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';
export type LocalImportRejection = {
  path: string;
  code: string;
  message: string;
};
export type LocalImportJob = {
  id: string;
  batch: string;
  status: LocalImportStatus;
  sources: string[];
  folder: string | null;
  mode: 'inbox' | 'folder';
  preserveFolders: boolean;
  totalFiles: number;
  totalBytes: number;
  processedFiles: number;
  processedBytes: number;
  imported: number;
  alreadyImported: number;
  duplicates: number;
  rejected: number;
  rejections: LocalImportRejection[];
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
  error: { code: string; message: string } | null;
};
type Outcome = 'imported' | 'existing' | 'duplicate';
type Source = { name: string; entries(): AsyncIterable<LocalImportEntry> };

/** Rejections kept in the job; the counter keeps the real total. */
export const maxListedRejections = 1000;

/** A file that is skipped and reported while the rest of the import continues. */
export class EntryRejected extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Checks type, size and path before reading a file from the server folder. */
export function checkLocalEntry(path: string, size: number, maxBytes: number) {
  const segments = path.split('/');
  const filename = segments.at(-1) ?? '';
  const unsupported = unsupportedDocumentMessage(filename);
  if (unsupported) return new EntryRejected('UNSUPPORTED_FORMAT', unsupported);
  if (size === 0)
    return new EntryRejected('EMPTY_FILE', 'El archivo está vacío.');
  if (size > maxBytes)
    return new EntryRejected(
      'MEDIA_TOO_LARGE',
      'El documento supera el límite de carga.',
    );
  if (
    !name.safeParse(filename).success ||
    segments
      .slice(0, -1)
      .some((segment) => !folderName.safeParse(segment).success)
  )
    return new EntryRejected(
      'INVALID_PATH',
      'El nombre del archivo o de una de sus carpetas no es válido o es demasiado largo.',
    );
  // Documents keeps up to 12 path segments; deeper folders are folded into the 11th.
  const kept =
    segments.length > 12
      ? [...segments.slice(0, 11), filename]
      : segments.slice();
  return { filename, sourcePath: kept.join('/') };
}

/** Same file, same batch, same upload id: resuming never adds a second copy. */
export function localUploadId(batch: string, path: string, identity: string) {
  const hex = createHash('sha256')
    .update(`${batch}\0${path}\0${identity}`)
    .digest('hex');
  const variant = ((Number.parseInt(hex[16] ?? '0', 16) & 0x3) | 0x8).toString(
    16,
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Counts the real totals first and then imports file by file. One rejected file
 * never stops the rest; an error that affects every file fails the job.
 */
export async function runLocalImport(
  job: LocalImportJob,
  sources: Source[],
  importOne: (entry: LocalImportEntry, path: string) => Promise<Outcome>,
  signal: AbortSignal,
) {
  const touch = () => {
    job.updatedAt = new Date().toISOString();
  };
  const reject = (path: string, code: string, message: string) => {
    job.rejected++;
    if (job.rejections.length < maxListedRejections)
      job.rejections.push({ path, code, message });
  };
  const unreadable = new Set<string>();
  try {
    job.status = 'scanning';
    touch();
    for (const source of sources) {
      try {
        for await (const entry of source.entries()) {
          signal.throwIfAborted();
          job.totalFiles++;
          job.totalBytes += entry.size;
        }
      } catch (failure) {
        if (signal.aborted) throw failure;
        unreadable.add(source.name);
        reject(
          source.name,
          'SOURCE_UNREADABLE',
          'No se pudo recorrer esta carpeta o ZIP. Revisa el disco y reanuda la importación.',
        );
      }
      touch();
    }
    job.status = 'running';
    touch();
    for (const source of sources) {
      if (unreadable.has(source.name)) continue;
      for await (const entry of source.entries()) {
        signal.throwIfAborted();
        const path = `${source.name}/${entry.path}`;
        try {
          const outcome = await importOne(entry, path);
          if (outcome === 'imported') job.imported++;
          else if (outcome === 'existing') job.alreadyImported++;
          else job.duplicates++;
        } catch (failure) {
          if (signal.aborted) throw failure;
          if (!(failure instanceof EntryRejected)) throw failure;
          reject(path, failure.code, failure.message);
        }
        job.processedFiles++;
        job.processedBytes += entry.size;
        touch();
      }
    }
    job.status = 'completed';
  } catch (failure) {
    if (signal.aborted) job.status = 'cancelled';
    else {
      job.status = 'failed';
      const known = failure as { code?: unknown; message?: unknown };
      job.error = {
        code: typeof known.code === 'string' ? known.code : 'IMPORT_FAILED',
        message:
          typeof known.message === 'string' && 'status' in (failure as object)
            ? known.message
            : 'La importación se detuvo por un error del servidor. Puedes reanudarla.',
      };
    }
  } finally {
    job.finishedAt = new Date().toISOString();
    touch();
  }
}

// Errors that would repeat for every file: stop and let the person resume.
const fatalCodes = new Set([
  'STORAGE_FULL',
  'LIBRARY_QUOTA',
  'MEDIA_NOT_CONFIGURED',
  'FAMILY_ACCESS_DENIED',
  'DOCUMENT_ACCESS_DENIED',
  'DOCUMENT_NOT_FOUND',
  'DOCUMENT_INBOX_UNAVAILABLE',
]);

const startInput = z.strictObject({
  sources: z
    .array(z.string().regex(/^[0-9a-f]{64}$/))
    .min(1)
    .max(128),
  folder: uuid.optional(),
  mode: z.enum(['inbox', 'folder']).default('inbox'),
  preserveFolders: z.boolean().default(true),
  /** Continues an earlier import: files already imported are not repeated. */
  batch: uuid.optional(),
});

type StoredJob = LocalImportJob & { owner: string; sourceIds: string[] };

/** Import from the read-only server folder shared with Photos (USB disks included). */
export function registerLocalImport(
  router: Router,
  services: DocumentServices,
  dependencies: DocumentsDependencies,
) {
  const { db, scope, error, parse, folder } = services;
  const source = dependencies.localImport;
  const { commit } = createIngest(services, dependencies);
  const jobs = new Map<string, StoredJob>();
  const controllers = new Map<string, AbortController>();
  const disabled = () =>
    error(
      403,
      'DOCUMENT_LOCAL_IMPORT_DISABLED',
      'La importación desde el servidor no está habilitada para esta cuenta.',
    );
  const enabled = () => {
    if (!source?.allowed()) throw disabled();
    return source;
  };
  const view = (
    { owner: _owner, sourceIds: _ids, ...job }: StoredJob,
    detail = false,
  ) => (detail ? job : { ...job, rejections: undefined });
  const find = (id: string) => {
    const job = jobs.get(parse(uuid, id));
    if (!job || job.owner !== scope().owner)
      throw error(
        404,
        'DOCUMENT_LOCAL_IMPORT_NOT_FOUND',
        'No encontramos esa importación.',
      );
    return job;
  };
  const active = (job: LocalImportJob) =>
    job.status === 'scanning' || job.status === 'running';

  function launch(job: StoredJob, sources: Source[]) {
    const controller = new AbortController();
    controllers.set(job.id, controller);
    const label =
      `Importación desde el servidor: ${job.sources.join(', ')}`.slice(0, 255);
    const importOne = async (
      entry: LocalImportEntry,
      path: string,
    ): Promise<Outcome> => {
      const checked = checkLocalEntry(path, entry.size, dependencies.maxBytes);
      if (checked instanceof EntryRejected) throw checked;
      const stream = await entry.open().catch(() => {
        throw new EntryRejected(
          'SOURCE_UNREADABLE',
          'El archivo no se pudo leer en el disco.',
        );
      });
      try {
        const result = await dependencies.stage(
          scope(),
          checked.filename,
          stream,
          entry.size,
          controller.signal,
          (file, publish) =>
            db.transaction((manager) =>
              commit(
                manager,
                file,
                publish,
                checked.filename,
                localUploadId(job.batch, path, entry.identity),
                {
                  folder: job.folder ?? undefined,
                  mode: job.mode,
                  batch: job.batch,
                  batchLabel: label,
                  sourcePath: checked.sourcePath,
                  preserveFolders: job.preserveFolders,
                },
                true,
              ),
            ),
        );
        return result.duplicate
          ? 'duplicate'
          : result.existing
            ? 'existing'
            : 'imported';
      } catch (failure) {
        stream.destroy();
        if (controller.signal.aborted) throw failure;
        const known = failure as { status?: unknown; code?: unknown };
        if (typeof known.status !== 'number' || typeof known.code !== 'string')
          throw new EntryRejected(
            'SOURCE_CHANGED',
            'El archivo cambió o no se pudo leer durante la importación.',
          );
        if (fatalCodes.has(known.code) || known.status === 503) throw failure;
        throw new EntryRejected(known.code, (failure as Error).message);
      }
    };
    // The job keeps the request context, so each transaction rechecks the session and role.
    void runLocalImport(job, sources, importOne, controller.signal).finally(
      () => controllers.delete(job.id),
    );
  }

  router.get('/local-imports', async (_req, res) => {
    if (!source?.allowed()) {
      res.json({ available: false, sources: [], jobs: [] });
      return;
    }
    const owner = scope().owner;
    res.json({
      available: true,
      sources: await source.list(),
      jobs: [...jobs.values()]
        .filter((job) => job.owner === owner)
        .reverse()
        .map((job) => view(job)),
    });
  });
  router.get('/local-imports/:id', (req, res) => {
    enabled();
    res.json(view(find(req.params.id), true));
  });
  router.post('/local-imports', async (req, res) => {
    const input = parse(startInput, req.body);
    const server = enabled();
    const { owner, actor } = scope();
    if ([...jobs.values()].some((job) => job.owner === owner && active(job)))
      throw error(
        409,
        'DOCUMENT_LOCAL_IMPORT_BUSY',
        'Ya hay una importación desde el servidor en curso.',
      );
    if (input.mode === 'folder' && !input.folder)
      throw error(
        400,
        'INVALID_INPUT',
        'Debes seleccionar una carpeta de destino.',
        [
          {
            path: ['folder'],
            message: 'Debes seleccionar una carpeta de destino.',
          },
        ],
      );
    if (input.folder) await folder(db, input.folder, true);
    if (input.batch) {
      // A batch that only found duplicates was never stored; another person's batch is hidden.
      const [batch] = await db.query(
        'SELECT owner_id=$2 AND created_by=$3 AS mine FROM public.document_import_batches WHERE id=$1',
        [input.batch, owner, actor],
      );
      if (batch && !batch.mine)
        throw error(
          404,
          'DOCUMENT_LOCAL_IMPORT_NOT_FOUND',
          'No encontramos esa importación.',
        );
    }
    const sources = await server.resolve(input.sources);
    const now = new Date().toISOString();
    const job: StoredJob = {
      id: randomUUID(),
      owner,
      sourceIds: input.sources,
      batch: input.batch ?? randomUUID(),
      status: 'scanning',
      sources: sources.map((item) => item.name),
      folder: input.folder ?? null,
      mode: input.mode,
      preserveFolders: input.preserveFolders,
      totalFiles: 0,
      totalBytes: 0,
      processedFiles: 0,
      processedBytes: 0,
      imported: 0,
      alreadyImported: 0,
      duplicates: 0,
      rejected: 0,
      rejections: [],
      startedAt: now,
      updatedAt: now,
      finishedAt: null,
      error: null,
    };
    jobs.set(job.id, job);
    for (const [id, old] of jobs)
      if (jobs.size > 20 && !active(old)) jobs.delete(id);
    launch(job, sources);
    res.status(202).json({ id: job.id, batch: job.batch });
  });
  router.post('/local-imports/:id/cancel', (req, res) => {
    enabled();
    const job = find(req.params.id);
    controllers.get(job.id)?.abort();
    res.status(202).json(view(job));
  });
  router.post('/local-imports/:id/resume', async (req, res) => {
    const server = enabled();
    const job = find(req.params.id);
    if (job.status !== 'cancelled' && job.status !== 'failed')
      throw error(
        409,
        'DOCUMENT_LOCAL_IMPORT_ACTIVE',
        'Solo se reanudan importaciones detenidas o con error.',
      );
    const sources = await server.resolve(job.sourceIds);
    Object.assign(job, {
      status: 'scanning',
      totalFiles: 0,
      totalBytes: 0,
      processedFiles: 0,
      processedBytes: 0,
      imported: 0,
      alreadyImported: 0,
      duplicates: 0,
      rejected: 0,
      rejections: [],
      finishedAt: null,
      error: null,
    });
    launch(job, sources);
    res.status(202).json({ id: job.id, batch: job.batch });
  });
}

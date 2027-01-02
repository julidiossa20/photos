import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import {
  checkLocalEntry,
  EntryRejected,
  type LocalImportJob,
  localUploadId,
  runLocalImport,
} from '../src/local-import.ts';
import type { LocalImportEntry } from '../src/types.ts';

const batch = '00000000-0000-4000-8000-000000000001';
const entry = (path: string, size = 10): LocalImportEntry => ({
  path,
  size,
  identity: `id:${path}`,
  open: async () => Readable.from([Buffer.alloc(size)]),
});
const source = (name: string, entries: LocalImportEntry[] | Error) => ({
  name,
  async *entries() {
    if (entries instanceof Error) throw entries;
    yield* entries;
  },
});
const newJob = (): LocalImportJob => ({
  id: batch,
  batch,
  status: 'scanning',
  sources: [],
  folder: null,
  mode: 'inbox',
  preserveFolders: true,
  totalFiles: 0,
  totalBytes: 0,
  processedFiles: 0,
  processedBytes: 0,
  imported: 0,
  alreadyImported: 0,
  duplicates: 0,
  rejected: 0,
  rejections: [],
  startedAt: '',
  updatedAt: '',
  finishedAt: null,
  error: null,
});

describe('server disk import', () => {
  it('checks format, size and names before reading a file', () => {
    expect(checkLocalEntry('USB/Facturas/luz.pdf', 10, 100)).toEqual({
      filename: 'luz.pdf',
      sourcePath: 'USB/Facturas/luz.pdf',
    });
    const code = (path: string, size = 10) =>
      (checkLocalEntry(path, size, 100) as EntryRejected).code;
    expect(code('USB/video.mp4')).toBe('UNSUPPORTED_FORMAT');
    expect(code('USB/sin-extension')).toBe('UNSUPPORTED_FORMAT');
    expect(code('USB/vacio.pdf', 0)).toBe('EMPTY_FILE');
    expect(code('USB/grande.pdf', 101)).toBe('MEDIA_TOO_LARGE');
    expect(code(`USB/${'a'.repeat(121)}/x.pdf`)).toBe('INVALID_PATH');
  });

  it('keeps at most 12 path segments, always with the file name', () => {
    const deep = `${Array.from({ length: 15 }, (_, i) => `c${i}`).join('/')}/a.txt`;
    const result = checkLocalEntry(deep, 1, 10) as { sourcePath: string };
    expect(result.sourcePath.split('/')).toHaveLength(12);
    expect(result.sourcePath.endsWith('/c10/a.txt')).toBe(true);
  });

  it('derives a stable upload id so a resumed import does not repeat files', () => {
    const id = localUploadId(batch, 'USB/a.pdf', 'x');
    expect(id).toBe(localUploadId(batch, 'USB/a.pdf', 'x'));
    expect(id).not.toBe(localUploadId(batch, 'USB/a.pdf', 'changed'));
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('counts real totals and continues after rejected files', async () => {
    const job = newJob();
    await runLocalImport(
      job,
      [
        source('USB', [entry('a.pdf'), entry('b.pdf', 5), entry('c.pdf')]),
        source('Roto', new Error('EIO')),
      ],
      async (_entry, path) => {
        if (path === 'USB/b.pdf')
          throw new EntryRejected('INVALID_DOCUMENT', 'Dañado');
        return path === 'USB/c.pdf' ? 'duplicate' : 'imported';
      },
      new AbortController().signal,
    );
    expect(job).toMatchObject({
      status: 'completed',
      totalFiles: 3,
      totalBytes: 25,
      processedFiles: 3,
      processedBytes: 25,
      imported: 1,
      duplicates: 1,
      rejected: 2,
    });
    expect(job.rejections.map((item) => item.code)).toEqual([
      'SOURCE_UNREADABLE',
      'INVALID_DOCUMENT',
    ]);
  });

  it('fails the job on errors that would repeat and stops when cancelled', async () => {
    const failed = newJob();
    await runLocalImport(
      failed,
      [source('USB', [entry('a.pdf'), entry('b.pdf')])],
      async () => {
        throw Object.assign(new Error('Sin espacio.'), {
          status: 507,
          code: 'STORAGE_FULL',
        });
      },
      new AbortController().signal,
    );
    expect(failed.status).toBe('failed');
    expect(failed.error).toEqual({
      code: 'STORAGE_FULL',
      message: 'Sin espacio.',
    });
    expect(failed.processedFiles).toBe(0);

    const controller = new AbortController();
    const cancelled = newJob();
    await runLocalImport(
      cancelled,
      [source('USB', [entry('a.pdf'), entry('b.pdf')])],
      async () => {
        controller.abort();
        return 'imported';
      },
      controller.signal,
    );
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.processedFiles).toBe(1);
    expect(cancelled.finishedAt).not.toBeNull();
  });
});

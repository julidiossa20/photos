import { opendir } from 'node:fs/promises';
import { join } from 'node:path';
import type { DataSource } from 'typeorm';
import { hasCode } from './errors.js';
import { verifyOriginalBytes } from './integrity.js';
import { withScratchIndex } from './scratch-index.js';
import {
  checkVolume,
  inspectDirectory,
  openRegularFile,
  type StorageSettings,
} from './volume.js';

type Issue =
  | 'unreferencedOriginal'
  | 'missingOriginal'
  | 'originalSizeMismatch'
  | 'originalHashMismatch'
  | 'orphanDerivative'
  | 'missingDerivative'
  | 'missingSnapshot'
  | 'pendingSnapshot'
  | 'missingSourceJson'
  | 'temporary'
  | 'incompleteImport'
  | 'unsafeEntry';

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const original = new RegExp(`^${uuid}/[0-9a-f]{2}/[0-9a-f]{64}$`);
const derivative = new RegExp(
  `^${uuid}/${uuid}/(?:(?:thumbnail|preview)\\.jpg|video\\.mp4)$`,
);
const sourceJson = new RegExp(`^sources/${uuid}/${uuid}/[0-9a-f]{64}\\.json$`);
const importId = new RegExp(`^${uuid}$`);

async function* entries(
  root: string,
  device: number,
  layers: number,
  prefix = '',
  unsafe?: (name: string) => void,
): AsyncGenerator<string> {
  const directory = join(root, prefix);
  try {
    await inspectDirectory(directory, device);
    for await (const entry of await opendir(directory)) {
      const key = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (layers > 1 && entry.isDirectory()) {
        yield* entries(root, device, layers - 1, key, unsafe);
      } else if (layers === 1 && entry.isFile()) {
        yield key;
      } else {
        unsafe?.(key);
      }
    }
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return;
    if (!prefix) throw error;
    unsafe?.(prefix);
  }
}

export function inspectLibraryStorage(
  db: DataSource,
  storage: StorageSettings,
) {
  return withScratchIndex(async (index) => {
    index.exec(
      'CREATE TABLE paths (kind TEXT, key TEXT, PRIMARY KEY (kind, key)); BEGIN;',
    );
    const save = index.prepare('INSERT INTO paths VALUES (?, ?)');
    const remove = index.prepare(
      'DELETE FROM paths WHERE kind = ? AND key = ?',
    );
    const lookup = index.prepare(
      'SELECT 1 FROM paths WHERE kind = ? AND key = ?',
    );
    const remaining = index.prepare('SELECT key FROM paths WHERE kind = ?');
    function paths(kind: string) {
      return {
        add: (key: string) => save.run(kind, key),
        delete: (key: string) => Number(remove.run(kind, key).changes) > 0,
        has: (key: string) => Boolean(lookup.get(kind, key)),
        *[Symbol.iterator]() {
          for (const row of remaining.iterate(kind)) {
            if (typeof row.key === 'string') yield row.key;
          }
        },
      };
    }
    const device = await checkVolume(storage);
    const report: Partial<
      Record<Issue, { count: number; examples: string[] }>
    > = {};
    const add = (issue: Issue, key: string) => {
      report[issue] ??= { count: 0, examples: [] };
      const item = report[issue];
      item.count++;
      // Report internal keys only. Never echo names of unexpected filesystem entries.
      if (issue !== 'unsafeEntry' && item.examples.length < 20)
        item.examples.push(key);
    };
    const collect = async (group: string, layers: number, pattern: RegExp) => {
      const found = paths(group);
      for await (const key of entries(
        join(storage.root, group),
        device,
        layers,
        '',
        () => add('unsafeEntry', group),
      )) {
        if (pattern.test(key)) found.add(key);
        else add('unsafeEntry', group);
      }
      return found;
    };

    const originals = await collect('originals', 3, original);
    const derivatives = await collect('derivatives', 3, derivative);
    const snapshots = await collect(
      'metadata',
      2,
      new RegExp(`^${uuid}/${uuid}\\.json$`),
    );
    const sidecars = await collect(
      'sources',
      3,
      new RegExp(`^${uuid}/${uuid}/[0-9a-f]{64}\\.json$`),
    );
    let cursor: [string | null, string | null] = [null, null];
    for (;;) {
      const rows: {
        owner_id: string;
        sha256: string;
        size_bytes: string;
        referenced: boolean;
      }[] = await db.query(
        `SELECT object.owner_id, object.sha256, object.size_bytes,
        (EXISTS (SELECT 1 FROM media item WHERE item.owner_id = object.owner_id AND item.sha256 = object.sha256)
          OR EXISTS(SELECT 1 FROM public.documents item WHERE item.owner_id=object.owner_id AND item.sha256=object.sha256)) AS referenced
        FROM media_objects object WHERE $1::uuid IS NULL OR (object.owner_id, object.sha256) > ($1::uuid, $2::char(64))
        ORDER BY object.owner_id, object.sha256 LIMIT 250`,
        cursor,
      );
      if (!rows.length) break;
      for (const row of rows) {
        const key = `${row.owner_id}/${row.sha256.slice(0, 2)}/${row.sha256}`;
        if (!row.referenced) add('unreferencedOriginal', key);
        if (!originals.delete(key)) {
          add('missingOriginal', key);
          continue;
        }
        try {
          const file = await openRegularFile(
            join(storage.root, 'originals', key),
            device,
          );
          const status = await verifyOriginalBytes(
            { size: file.size, stream: file.handle.createReadStream() },
            row.size_bytes,
            row.sha256,
          );
          if (status === 'size-mismatch') add('originalSizeMismatch', key);
          if (status === 'hash-mismatch') add('originalHashMismatch', key);
        } catch {
          add('missingOriginal', key);
        }
      }
      const last = rows[rows.length - 1];
      if (last) cursor = [last.owner_id, last.sha256];
    }
    for (const key of originals) add('unreferencedOriginal', key);

    let after: string | null = null;
    for (;;) {
      const rows: {
        id: string;
        owner_id: string;
        snapshot_pending: boolean;
        status: string | null;
        family_video: boolean;
      }[] = await db.query(
        `SELECT item.id, item.owner_id, item.snapshot_pending, job.status,
          library.personal_owner IS NULL AND original.mime = 'video/mp4' AS family_video
        FROM media item JOIN libraries library ON library.id = item.owner_id
        JOIN media_objects original ON original.owner_id = item.owner_id AND original.sha256 = item.sha256
        LEFT JOIN processing_jobs job ON job.media_id = item.id AND job.owner_id = item.owner_id
        WHERE $1::uuid IS NULL OR item.id > $1 ORDER BY item.id LIMIT 250`,
        [after],
      );
      if (!rows.length) break;
      for (const item of rows) {
        const key = `${item.owner_id}/${item.id}`;
        if (item.snapshot_pending) add('pendingSnapshot', `${key}.json`);
        if (!snapshots.has(`${key}.json`))
          add('missingSnapshot', `${key}.json`);
        const files = item.family_video
          ? ['thumbnail.jpg', 'preview.jpg', 'video.mp4']
          : ['thumbnail.jpg', 'preview.jpg'];
        for (const file of files) {
          const name = `${key}/${file}`;
          if (!derivatives.delete(name) && item.status === 'ready')
            add('missingDerivative', name);
        }
        after = item.id;
      }
    }
    for (const key of derivatives) add('orphanDerivative', key);

    let lastKey = '';
    for (;;) {
      const rows: { sidecar_key: string }[] = await db.query(
        'SELECT DISTINCT sidecar_key FROM import_entries WHERE sidecar_key > $1 ORDER BY sidecar_key LIMIT 250',
        [lastKey],
      );
      if (!rows.length) break;
      for (const { sidecar_key: key } of rows) {
        if (!sourceJson.test(key)) add('unsafeEntry', 'sources');
        else if (!sidecars.has(key.slice('sources/'.length)))
          add('missingSourceJson', key);
        lastKey = key;
      }
    }

    for (const [group, pattern, issue] of [
      ['temporary', /^write-[a-zA-Z0-9]{6}$/, 'temporary'],
      ['imports', importId, 'incompleteImport'],
    ] as const) {
      const root = join(storage.root, group);
      try {
        await inspectDirectory(root, device);
        for await (const entry of await opendir(root)) {
          if (!entry.isDirectory() || !pattern.test(entry.name)) continue;
          if (group === 'imports') {
            const manifest = await openRegularFile(
              join(root, entry.name, 'files.ndjson'),
              device,
            ).catch(() => undefined);
            if (manifest) {
              await manifest.handle.close();
              continue;
            }
          }
          add(issue, entry.name);
        }
      } catch (error) {
        if (!hasCode(error, 'ENOENT')) throw error;
      }
    }
    return report;
  });
}

import { resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { withScratchIndex } from '../storage/scratch-index.js';
import { inspectDirectory } from '../storage/volume.js';
import {
  artifact,
  digest,
  header,
  type PortableArtifact,
  readArtifact,
  readPortableJson,
} from './portable-files.js';
import { portableRow } from './portable-rows.js';

const footer = z.strictObject({ complete: z.number().int().nonnegative() });

type PortableLibrary = {
  root: string;
  dev: number;
  owner: string;
  files: number;
  catalogSha256: string;
  sources(): Iterable<PortableArtifact>;
};

function requireReference(valid: unknown) {
  if (!valid) throw new Error('El catálogo tiene referencias incompletas.');
}

export async function* readPortableCatalog(
  root: string,
  dev: number,
  expected: string,
) {
  for await (const value of readPortableJson(
    root,
    dev,
    'catalog.ndjson',
    16 * 1024 ** 2,
    expected,
  ))
    yield portableRow.parse(value);
}

async function verifyCatalog(library: PortableLibrary, index: DatabaseSync) {
  const { root, dev, owner, catalogSha256 } = library;
  const exists = index.prepare(
    'SELECT 1 FROM records WHERE kind = ? AND id = ?',
  );
  const file = index.prepare('SELECT bytes FROM artifacts WHERE path = ?');
  const add = index.prepare(
    'INSERT INTO records (kind, id, related) VALUES (?, ?, ?)',
  );
  const remember = (kind: string, id: string, related: string | null = null) =>
    add.run(kind, id, related);
  const has = (kind: string, id: string) => Boolean(exists.get(kind, id));

  for await (const row of readPortableCatalog(root, dev, catalogSha256)) {
    switch (row.kind) {
      case 'media':
        requireReference(
          file.get(`originals/${row.sha256}`)?.bytes ===
            Number(row.size_bytes) &&
            file.get(`metadata/${row.id}.json`) &&
            row.metadata.id === row.id &&
            row.metadata.sha256 === row.sha256 &&
            row.metadata.mime === row.mime &&
            row.metadata.size === Number(row.size_bytes) &&
            (!row.geocode || row.metadata.location !== null),
        );
        remember(row.kind, row.id);
        break;
      case 'folder':
        requireReference(!row.parent_id || has('folder', row.parent_id));
        remember(row.kind, row.id);
        break;
      case 'album':
        requireReference(
          (!row.cover_id || (has('media', row.cover_id) && !row.rules)) &&
            (!row.folder_id || has('folder', row.folder_id)) &&
            (!row.rules || Object.keys(row.rules).length > 0),
        );
        remember(row.kind, row.id);
        if (row.rules) remember('smart_album', row.id);
        break;
      case 'membership':
        requireReference(
          has('album', row.album_id) &&
            !has('smart_album', row.album_id) &&
            has('media', row.media_id),
        );
        remember(row.kind, `${row.album_id}:${row.media_id}`);
        break;
      case 'folder_membership':
        requireReference(
          has('folder', row.folder_id) && has('media', row.media_id),
        );
        remember(row.kind, `${row.folder_id}:${row.media_id}`);
        break;
      case 'tag':
      case 'import':
        remember(row.kind, row.id);
        break;
      case 'tag_membership':
        requireReference(has('tag', row.tag_id) && has('media', row.media_id));
        remember(row.kind, `${row.tag_id}:${row.media_id}`);
        break;
      case 'photo_group':
        requireReference(
          !row.representative_id || has('media', row.representative_id),
        );
        remember(row.kind, row.id, row.representative_id);
        break;
      case 'photo_group_member':
        requireReference(
          has('photo_group', row.group_id) && has('media', row.media_id),
        );
        remember(row.kind, row.media_id, row.group_id);
        break;
      case 'source':
      case 'history':
        requireReference(has('media', row.media_id));
        remember(row.kind, row.id);
        break;
      case 'entry': {
        const prefix = `sources/${owner}/${row.job_id}/`;
        requireReference(
          has('import', row.job_id) &&
            (!row.media_id || has('media', row.media_id)) &&
            (!row.sidecar_key ||
              (row.sidecar_key.startsWith(prefix) &&
                file.get(
                  `sources/${row.job_id}/${row.sidecar_key.slice(prefix.length)}`,
                ))),
        );
        remember(
          row.kind,
          JSON.stringify([row.job_id, row.part, row.source_path]),
        );
        break;
      }
    }
  }
  requireReference(
    !index
      .prepare(`
    SELECT 1 FROM records grp WHERE grp.kind = 'photo_group' AND grp.related IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM records member WHERE member.kind = 'photo_group_member'
        AND member.id = grp.related AND member.related = grp.id) LIMIT 1
  `)
      .get(),
  );
}

export async function withVerifiedLibrary<T>(
  location: string,
  use: (library: PortableLibrary) => Promise<T>,
) {
  const root = resolve(location);
  const { dev } = await inspectDirectory(root);
  return withScratchIndex(async (index) => {
    index.exec(`
        CREATE TABLE artifacts (path TEXT PRIMARY KEY, sha256 TEXT NOT NULL, bytes INTEGER NOT NULL);
        CREATE TABLE records (kind TEXT NOT NULL, id TEXT NOT NULL, related TEXT, PRIMARY KEY (kind, id));
        BEGIN;
      `);
    const add = index.prepare('INSERT INTO artifacts VALUES (?, ?, ?)');
    let owner: string | undefined;
    let files = 0;
    let complete = false;
    let catalogSha256: string | undefined;
    for await (const value of readPortableJson(
      root,
      dev,
      'manifest.ndjson',
      1024,
    )) {
      if (complete) throw new Error('Manifiesto inválido.');
      if (!owner) {
        owner = header.parse(value).ownerId;
        continue;
      }
      const last = footer.safeParse(value);
      if (last.success) {
        complete = last.data.complete === files;
        if (!complete) throw new Error('La exportación está incompleta.');
        continue;
      }
      const entry = artifact.parse(value);
      add.run(entry.path, entry.sha256, entry.bytes);
      const actual = await digest(await readArtifact(root, entry.path, dev));
      if (
        actual.bytes !== entry.bytes ||
        actual.sha256 !== entry.sha256 ||
        (entry.path.startsWith('originals/') &&
          entry.path.slice(10) !== actual.sha256)
      )
        throw new Error('La exportación contiene un archivo dañado.');
      if (entry.path === 'catalog.ndjson') catalogSha256 = entry.sha256;
      files++;
    }
    if (!owner || !complete || !catalogSha256)
      throw new Error('La exportación está incompleta.');
    const sources = index.prepare(
      "SELECT path, sha256, bytes FROM artifacts WHERE path GLOB 'sources/*' ORDER BY path",
    );
    const library = {
      root,
      dev,
      owner,
      files,
      catalogSha256,
      *sources() {
        for (const entry of sources.iterate()) yield artifact.parse(entry);
      },
    };
    await verifyCatalog(library, index);
    return await use(library);
  });
}

export function verifyLibraryExport(location: string) {
  return withVerifiedLibrary(location, async ({ files }) => ({ files }));
}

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
      case 'document_folder':
        requireReference(
          !row.parent_id || has('document_folder', row.parent_id),
        );
        remember(row.kind, row.id);
        break;
      case 'document':
        requireReference(
          has('document_folder', row.folder_id) &&
            (!row.annex_of || has('document', row.annex_of)) &&
            file.get(`originals/${row.sha256}`)?.bytes ===
              Number(row.size_bytes),
        );
        remember(row.kind, row.id);
        break;
      case 'document_processing':
        requireReference(has('document', row.document_id));
        remember(row.kind, row.document_id);
        break;
      case 'document_favorite':
      case 'document_removal':
        requireReference(has('document', row.document_id));
        remember(row.kind, `${row.document_id}:${row.user_id}`);
        break;
      case 'document_link':
        requireReference(
          row.first_id.toLowerCase() < row.second_id.toLowerCase() &&
            has('document', row.first_id) &&
            has('document', row.second_id),
        );
        remember(row.kind, `${row.first_id}:${row.second_id}`);
        break;
      case 'document_history':
        requireReference(has('document', row.document_id));
        break;
      case 'document_folder_retirement':
        requireReference(has('document_folder', row.folder_id));
        remember(row.kind, row.folder_id);
        break;
      case 'home_setting':
        remember(row.kind, 'settings');
        break;
      case 'application_access':
        remember(row.kind, `${row.user_id}:${row.application}`);
        break;
      case 'home_category':
        remember(row.kind, row.id);
        break;
      case 'home_account':
        remember(row.kind, row.id);
        break;
      case 'home_transfer':
        requireReference(
          row.source_id !== row.destination_id &&
            has('home_account', row.source_id) &&
            has('home_account', row.destination_id),
        );
        remember(row.kind, row.id);
        break;
      case 'home_debt':
        requireReference(!row.document_id || has('document', row.document_id));
        remember(row.kind, row.id);
        break;
      case 'home_debt_payment':
        requireReference(
          has('home_debt', row.debt_id) && has('home_account', row.account_id),
        );
        remember(row.kind, row.id, row.debt_id);
        if (row.replaces_id)
          remember('home_payment_correction', row.replaces_id, row.id);
        if (row.deleted_at) remember('home_payment_reversed', row.id);
        break;
      case 'home_recipe':
        requireReference(!row.picture_id || has('media', row.picture_id));
        remember(row.kind, row.id);
        break;
      case 'home_meal':
        requireReference(!row.recipe_id || has('home_recipe', row.recipe_id));
        remember(row.kind, row.id);
        break;
      case 'home_shopping_list':
        remember(row.kind, row.id);
        break;
      case 'home_shopping_item':
        requireReference(has('home_shopping_list', row.list_id));
        remember(row.kind, row.id);
        break;
      case 'home_bill':
        requireReference(
          (!row.category_id || has('home_category', row.category_id)) &&
            (!row.document_id || has('document', row.document_id)),
        );
        remember(row.kind, row.id);
        break;
      case 'home_movement':
        requireReference(
          (!row.category_id || has('home_category', row.category_id)) &&
            (!row.bill_id || has('home_bill', row.bill_id)) &&
            (!row.account_id || has('home_account', row.account_id)) &&
            (!row.debt_payment_id ||
              has('home_debt_payment', row.debt_payment_id)) &&
            (!row.document_id || has('document', row.document_id)),
        );
        if (row.debt_payment_id)
          remember('home_payment_movement', row.debt_payment_id);
        remember(row.kind, row.id);
        break;
      case 'home_budget':
        requireReference(has('home_category', row.category_id));
        remember(row.kind, row.id);
        break;
      case 'home_goal':
        remember(row.kind, row.id);
        break;
      case 'home_contribution':
        requireReference(has('home_goal', row.goal_id));
        remember(row.kind, row.id);
        break;
      case 'home_event':
        remember(row.kind, row.id);
        break;
      case 'home_activity':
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
  requireReference(
    !index
      .prepare(`
      SELECT 1 FROM records payment WHERE payment.kind = 'home_debt_payment'
        AND NOT EXISTS (SELECT 1 FROM records movement
          WHERE movement.kind = 'home_payment_movement' AND movement.id = payment.id)
      UNION ALL
      SELECT 1 FROM records correction
        JOIN records replacement ON replacement.kind = 'home_debt_payment' AND replacement.id = correction.related
      WHERE correction.kind = 'home_payment_correction' AND (
        correction.id = correction.related OR NOT EXISTS (
          SELECT 1 FROM records original JOIN records reversed
            ON reversed.kind = 'home_payment_reversed' AND reversed.id = original.id
          WHERE original.kind = 'home_debt_payment' AND original.id = correction.id
            AND original.related = replacement.related)
      ) LIMIT 1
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

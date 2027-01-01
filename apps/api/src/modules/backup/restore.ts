import { link, mkdtemp, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { homeCountryFor } from '@photos/shared';
import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';
import { locationPoint } from '../media/geography-sql.js';
import { reconcileMetadataSnapshots } from '../media/snapshots.js';
import { hasCode } from '../storage/errors.js';
import { withStagedOriginal } from '../storage/originals.js';
import {
  checkVolume,
  ensureDirectory,
  openRegularFile,
  removeTemporary,
  type StorageSettings,
  syncDirectory,
} from '../storage/volume.js';
import {
  digest,
  type PortableArtifact,
  readArtifact,
} from './portable-files.js';
import { readPortableCatalog, withVerifiedLibrary } from './verify.js';

const tables = {
  folder: 'album_folders',
  album: 'albums',
  membership: 'album_media',
  folder_membership: 'family_folder_media',
  tag: 'media_tags',
  tag_membership: 'media_tag_memberships',
  photo_group_member: 'photo_group_members',
  source: 'media_sources',
  history: 'media_metadata_history',
  document_folder: 'album_folders',
  document: 'documents',
  document_favorite: 'document_favorites',
  document_removal: 'document_removals',
  document_link: 'document_links',
  document_history: 'document_history',
  document_folder_retirement: 'document_folder_retirements',
  home_category: 'home.categories',
  home_account: 'home.accounts',
  home_transfer: 'home.transfers',
  home_debt: 'home.debts',
  home_debt_payment: 'home.debt_payments',
  home_recipe: 'home.recipes',
  home_meal: 'home.meals',
  home_shopping_list: 'home.shopping_lists',
  home_shopping_item: 'home.shopping_items',
  home_bill: 'home.bills',
  home_movement: 'home.movements',
  home_budget: 'home.budgets',
  home_goal: 'home.goals',
  home_contribution: 'home.contributions',
  home_event: 'home.events',
} as const;
const ownerless = new Set([
  'document_processing',
  'document_favorite',
  'document_removal',
  'document_link',
  'document_history',
]);

async function insert(
  manager: EntityManager,
  owner: string,
  table: string,
  fields: Record<string, unknown>,
  rowKind = '',
) {
  // Keys come from the portable row schemas and the static mappings below.
  const entries = (
    ownerless.has(rowKind)
      ? Object.entries(fields)
      : Object.entries({ owner_id: owner, ...fields })
  ).filter(([, value]) => value !== undefined);
  const columns = entries.map(([column]) => column).join(', ');
  const parameters = entries.map((_, index) => `$${index + 1}`).join(', ');
  await manager.query(
    `INSERT INTO ${table} (${columns}) VALUES (${parameters})`,
    entries.map(([, value]) => value),
  );
}

async function emptyDestination(manager: EntityManager, owner: string) {
  const [account] = await manager.query(
    'SELECT id FROM libraries WHERE id = $1 FOR UPDATE',
    [owner],
  );
  if (!account) throw new Error('El catálogo de destino no existe.');
  const [contents]: { occupied: boolean }[] = await manager.query(
    `SELECT EXISTS (SELECT 1 FROM media_objects WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM albums WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM album_folders WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM media_tags WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM photo_groups WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM import_jobs WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM documents WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM document_favorites favorite
        JOIN documents item ON item.id=favorite.document_id AND item.owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.settings WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.recipes WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.meals WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.shopping_lists WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.categories WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.bills WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.movements WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.budgets WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.goals WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.accounts WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.transfers WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.debts WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.debt_payments WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.events WHERE owner_id = $1)
      OR EXISTS (SELECT 1 FROM home.activity WHERE owner_id = $1) AS occupied`,
    [owner],
  );
  if (contents?.occupied)
    throw new Error('El catálogo de destino debe estar vacío.');
}

function within(parent: string, child: string) {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`);
}

async function restoreSidecar(
  storage: StorageSettings,
  device: number,
  owner: string,
  artifact: PortableArtifact,
  input: () => ReturnType<typeof readArtifact>,
) {
  const [, job, filename] = artifact.path.split('/');
  if (!job || !filename) throw new Error('Ruta de procedencia inválida.');
  const root = join(storage.root, 'sources');
  const library = join(root, owner);
  const folder = join(library, job);
  for (const directory of [root, library, folder])
    await ensureDirectory(directory, device);
  const temporary = await mkdtemp(join(storage.root, 'temporary', 'write-'));
  const staged = join(temporary, 'data');
  const destination = join(folder, filename);
  const verify = ({ bytes, sha256 }: { bytes: number; sha256: string }) => {
    if (artifact.bytes !== bytes || artifact.sha256 !== sha256)
      throw new Error('Un archivo de procedencia no coincide con su SHA-256.');
  };
  try {
    verify(await digest(await input(), staged));
    try {
      await link(staged, destination);
    } catch (failure) {
      if (!hasCode(failure, 'EEXIST')) throw failure;
      const current = await openRegularFile(destination, device);
      verify(await digest(current.handle.createReadStream()));
    }
    await syncDirectory(folder);
  } finally {
    await removeTemporary(temporary);
  }
}

export async function restoreLibrary(
  db: DataSource,
  storage: StorageSettings,
  destination: string,
  location: string,
) {
  const owner = z.uuid().parse(destination);
  const source = await realpath(location);
  const target = await realpath(storage.root);
  if (within(source, target) || within(target, source))
    throw new Error('Usa un respaldo independiente del volumen multimedia.');
  const device = await checkVolume(storage);
  const restored = await withVerifiedLibrary(location, async (backup) =>
    db.transaction(async (manager) => {
      await emptyDestination(manager, owner);
      let originals = 0;
      let bytes = 0n;
      let legacyCurrency = 'COP';
      for await (const row of readPortableCatalog(
        backup.root,
        backup.dev,
        backup.catalogSha256,
      )) {
        switch (row.kind) {
          case 'media': {
            const { kind: _kind, mime, size_bytes, geocode, ...media } = row;
            bytes += BigInt(size_bytes);
            if (
              storage.quotaBytes !== undefined &&
              bytes > BigInt(storage.quotaBytes)
            )
              throw new Error(
                'La biblioteca restaurada supera la cuota del destino.',
              );
            const size = Number(size_bytes);
            const input = await readArtifact(
              backup.root,
              `originals/${media.sha256}`,
              backup.dev,
            );
            try {
              await withStagedOriginal(
                storage,
                { libraryId: owner, input, expectedBytes: size },
                async (staged, publish) => {
                  if (staged.sha256 !== media.sha256 || staged.mime !== mime)
                    throw new Error(
                      'El original no coincide con su SHA-256 o formato.',
                    );
                  await publish();
                },
              );
            } finally {
              input.destroy();
            }
            await insert(manager, owner, 'media_objects', {
              sha256: media.sha256,
              size_bytes,
              mime,
            });
            await insert(manager, owner, 'media', media);
            if (geocode && media.metadata.location)
              await manager.query(
                `INSERT INTO media_geocodes(owner_id,media_id,point,status,label,provider)
                  SELECT owner_id,id,(${locationPoint('item')}),'resolved',$3,$4
                  FROM media item WHERE owner_id=$1 AND id=$2`,
                [owner, media.id, geocode, geocode.source],
              );
            await insert(manager, owner, 'processing_jobs', {
              media_id: media.id,
            });
            originals++;
            break;
          }
          case 'import': {
            const { kind: _kind, status, ...job } = row;
            await insert(manager, owner, 'import_jobs', {
              ...job,
              status: status === 'running' ? 'cancelled' : status,
            });
            break;
          }
          case 'entry': {
            const { kind: _kind, sidecar_key, ...entry } = row;
            await insert(manager, owner, 'import_entries', {
              ...entry,
              sidecar_key: sidecar_key
                ? `sources/${owner}/${sidecar_key.split('/').slice(2).join('/')}`
                : null,
              result:
                entry.result ??
                (entry.status === 'finished'
                  ? 'conserved'
                  : entry.status === 'failed'
                    ? 'failed'
                    : 'pending'),
            });
            break;
          }
          case 'photo_group': {
            const { kind: _kind, group_kind, ...group } = row;
            await insert(manager, owner, 'photo_groups', {
              ...group,
              kind: group_kind,
            });
            break;
          }
          case 'document': {
            await manager.query(
              `INSERT INTO media_objects(owner_id,sha256,size_bytes,mime) VALUES($1,$2,$3,$4)
                ON CONFLICT DO NOTHING`,
              [owner, row.sha256, row.size_bytes, row.mime],
            );
            await insert(
              manager,
              owner,
              'documents',
              {
                id: row.id,
                sha256: row.sha256,
                folder_id: row.folder_id,
                submitted_by: row.submitted_by,
                upload_id: row.upload_id,
                original_name: row.original_name,
                mime: row.mime,
                source_path: row.source_path,
                name: row.name,
                description: row.description,
                document_date: row.document_date,
                tags: row.tags,
                state: row.state,
                created_at: row.created_at,
                updated_at: row.updated_at,
                archived_at: row.archived_at,
                trashed_at: row.trashed_at,
                expires_on: row.expires_on,
                // Backups created before the inbox existed only contain filed documents.
                organization: row.organization ?? 'organized',
                organized_at: row.organized_at,
                annex_of: row.annex_of ?? null,
                annex_kind: row.annex_of ? (row.annex_kind ?? 'other') : null,
                annex_label: row.annex_of ? (row.annex_label ?? null) : null,
                annex_position: row.annex_of
                  ? (row.annex_position ?? null)
                  : null,
              },
              'document',
            );
            break;
          }
          case 'document_processing': {
            await insert(
              manager,
              owner,
              'document_processing',
              {
                document_id: row.document_id,
                status: row.status === 'queued' ? 'pending' : row.status,
                page_count: row.page_count,
                content: row.content,
                text_status: row.text_status,
                total_pages: row.total_pages,
              },
              'document_processing',
            );
            break;
          }
          case 'home_setting': {
            legacyCurrency = row.currency;
            await manager.query(
              'INSERT INTO home.settings(owner_id,currency) VALUES($1,$2) ON CONFLICT DO NOTHING',
              [owner, row.currency],
            );
            break;
          }
          case 'home_recipe': {
            await insert(
              manager,
              owner,
              'home.recipes',
              {
                id: row.id,
                name: row.name,
                description: row.description,
                servings: row.servings,
                minutes: row.minutes,
                category: row.category,
                tags: row.tags,
                steps: row.steps,
                notes: row.notes,
                ingredients: JSON.stringify(row.ingredients),
                picture_id: row.picture_id,
                favorite: row.favorite,
                deleted_at: row.deleted_at,
              },
              'home_recipe',
            );
            if (row.image)
              await manager.query(
                'INSERT INTO home.recipe_images(owner_id,recipe_id,image) VALUES($1,$2,$3)',
                [owner, row.id, row.image],
              );
            break;
          }
          case 'home_movement': {
            const {
              kind: _movement,
              movement_kind,
              currency = legacyCurrency,
              country = homeCountryFor(currency),
              ...movement
            } = row;
            await insert(
              manager,
              owner,
              'home.movements',
              { ...movement, kind: movement_kind, currency, country },
              'home_movement',
            );
            break;
          }
          case 'home_bill':
          case 'home_budget':
          case 'home_goal': {
            const {
              kind,
              currency = legacyCurrency,
              country = homeCountryFor(currency),
              ...data
            } = row;
            await insert(manager, owner, tables[kind], {
              ...data,
              currency,
              country,
            });
            break;
          }
          case 'home_contribution': {
            const {
              kind: _contribution,
              contribution_kind,
              ...contribution
            } = row;
            await insert(
              manager,
              owner,
              'home.contributions',
              { ...contribution, kind: contribution_kind },
              'home_contribution',
            );
            break;
          }
          case 'home_activity': {
            await insert(
              manager,
              owner,
              'home.activity',
              {
                entity: row.entity,
                resource_id: row.resource_id,
                operation: row.operation,
                actor_id: row.actor_id,
                effective_id: row.effective_id,
                created_at: row.created_at,
              },
              'home_activity',
            );
            break;
          }
          case 'application_access': {
            await manager.query(
              `INSERT INTO application_access(user_id,application,enabled) VALUES($1,$2,$3)
                ON CONFLICT DO NOTHING`,
              [row.user_id, row.application, row.enabled],
            );
            break;
          }
          case 'document_link': {
            const { kind, relation, ...fields } = row;
            await insert(
              manager,
              owner,
              tables[kind],
              { ...fields, kind: relation },
              kind,
            );
            break;
          }
          case 'document_folder':
          case 'document_favorite':
          case 'document_removal':
          case 'document_history':
          case 'document_folder_retirement': {
            const { kind, ...data } = row;
            await insert(manager, owner, tables[kind], data, kind);
            break;
          }
          default: {
            const { kind, ...data } = row;
            await insert(manager, owner, tables[kind], data);
          }
        }
      }
      for (const source of backup.sources())
        await restoreSidecar(storage, device, owner, source, () =>
          readArtifact(backup.root, source.path, backup.dev),
        );
      return originals;
    }),
  );
  const snapshots = await reconcileMetadataSnapshots(db, storage, owner);
  return { originals: restored, snapshots };
}

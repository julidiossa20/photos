import { link, mkdtemp, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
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
} as const;

async function insert(
  manager: EntityManager,
  owner: string,
  table: string,
  fields: Record<string, unknown>,
) {
  // Keys come from the portable row schemas and the static mappings below.
  const entries = Object.entries({ owner_id: owner, ...fields }).filter(
    ([, value]) => value !== undefined,
  );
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
      OR EXISTS (SELECT 1 FROM import_jobs WHERE owner_id = $1) AS occupied`,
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

import {
  lstat,
  mkdir,
  open,
  opendir,
  realpath,
  rename,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { locationPoint } from '../media/geography-sql.js';
import { openOriginal } from '../storage/originals.js';
import {
  checkVolume,
  ensureDirectory,
  inspectDirectory,
  type StorageSettings,
  syncDirectory,
} from '../storage/volume.js';
import { artifact, digest, hash, readArtifact } from './portable-files.js';

export { verifyLibraryExport } from './verify.js';

const uuid = z.uuid();
const rows = [
  [
    'media',
    `SELECT item.id, item.sha256, item.metadata, sort_at, favorite, trashed_at, mime, size_bytes,
      metadata_revision, review_state, review_revision, reviewed_at, geo.label AS geocode
      FROM media item JOIN media_objects USING (owner_id, sha256)
      LEFT JOIN media_geocodes geo ON geo.owner_id=item.owner_id AND geo.media_id=item.id
        AND geo.point=(${locationPoint('item')}) AND geo.status='resolved'
      WHERE item.owner_id = $1 ORDER BY item.id`,
  ],
  [
    'folder',
    `WITH RECURSIVE tree AS (
      SELECT id, parent_id, name, description, created_at, updated_at, 0 AS depth
      FROM album_folders WHERE owner_id = $1 AND application = 'photos' AND parent_id IS NULL
      UNION ALL
      SELECT folder.id, folder.parent_id, folder.name, folder.description,
        folder.created_at, folder.updated_at, tree.depth + 1
      FROM tree JOIN album_folders folder ON folder.owner_id = $1 AND folder.parent_id = tree.id
    ) SELECT id, parent_id, name, description, created_at, updated_at FROM tree ORDER BY depth, id`,
  ],
  [
    'album',
    'SELECT id, name, description, cover_id, folder_id, rules, created_at, updated_at FROM albums WHERE owner_id = $1 ORDER BY id',
  ],
  [
    'tag',
    'SELECT id, name, normalized_name, revision, created_at, updated_at FROM media_tags WHERE owner_id = $1 ORDER BY id',
  ],
  [
    'tag_membership',
    'SELECT tag_id, media_id FROM media_tag_memberships WHERE owner_id = $1 ORDER BY tag_id, media_id',
  ],
  [
    'history',
    'SELECT id, media_id, actor_id, operation_id, changes, changed_at FROM media_metadata_history WHERE owner_id = $1 ORDER BY changed_at, id',
  ],
  [
    'photo_group',
    'SELECT id, kind AS group_kind, representative_id FROM photo_groups WHERE owner_id = $1 ORDER BY id',
  ],
  [
    'photo_group_member',
    'SELECT group_id, media_id FROM photo_group_members WHERE owner_id = $1 ORDER BY group_id, media_id',
  ],
  [
    'membership',
    'SELECT album_id, media_id FROM album_media WHERE owner_id = $1 ORDER BY album_id, media_id',
  ],
  [
    'folder_membership',
    'SELECT folder_id, media_id FROM family_folder_media WHERE owner_id = $1 ORDER BY folder_id, media_id',
  ],
  [
    'source',
    'SELECT id, media_id, source_key, metadata, private_tags FROM media_sources WHERE owner_id = $1 ORDER BY id',
  ],
  [
    'import',
    'SELECT id, fingerprint, status, summary, updated_at FROM import_jobs WHERE owner_id = $1 ORDER BY id',
  ],
  [
    'entry',
    'SELECT job_id, part, source_path, sidecar_key, media_id, status, entry_kind, result, error_code FROM import_entries WHERE owner_id = $1 ORDER BY job_id, part, source_path',
  ],
] as const;

export async function exportLibrary(
  db: DataSource,
  storage: StorageSettings,
  ownerId: string,
  location: string,
  familyActor?: string,
) {
  const owner = uuid.parse(ownerId);
  const actor = familyActor ? uuid.parse(familyActor) : null;
  const authorization = `SELECT library.id FROM libraries library WHERE library.id = $1 AND (
    (library.personal_owner IS NOT NULL AND $2::uuid IS NULL) OR
    (library.personal_owner IS NULL AND EXISTS (SELECT 1 FROM family_members member JOIN users account ON account.id = user_id
      WHERE library_id = library.id AND user_id = $2 AND accepted AND member.role = 'administrator'
        AND account.state = 'active' AND NOT account.password_temporary
        AND EXISTS (SELECT 1 FROM sessions session WHERE session.user_id = account.id
          AND session.family_admin_mode AND session.revoked_at IS NULL AND session.expires_at > now())))
  )`;
  if (!(await db.query(authorization, [owner, actor])).length)
    throw new Error('La exportación requiere una biblioteca autorizada.');
  const requested = resolve(location);
  const root = resolve(
    await realpath(dirname(requested)),
    relative(dirname(requested), requested),
  );
  const parent = await inspectDirectory(dirname(root));
  const within = relative(await realpath(storage.root), root);
  if (
    !within ||
    (!isAbsolute(within) && within !== '..' && !within.startsWith(`..${sep}`))
  )
    throw new Error('Elige un destino fuera del volumen multimedia.');
  const sourceDev = await checkVolume(storage);
  await mkdir(root, { mode: 0o700 });
  for (const folder of ['originals', 'metadata', 'sources'])
    await ensureDirectory(join(root, folder), parent.dev);
  const staging = join(root, 'manifest.partial');
  const manifest = await open(staging, 'wx', 0o600);
  let count = 0;
  const record = async (
    path: string,
    result: { bytes: number; sha256: string },
  ) => {
    await manifest.writeFile(`${JSON.stringify({ path, ...result })}\n`);
    count++;
  };
  const write = async (key: string, stream: Readable) => {
    artifact.shape.path.parse(key);
    const result = await digest(stream, join(root, key));
    if (
      key.startsWith('originals/') &&
      hash.parse(key.slice(10)) !== result.sha256
    )
      throw new Error('El original ya no coincide con su SHA-256.');
    await record(key, result);
  };
  try {
    await manifest.writeFile(
      `${JSON.stringify({ version: 1, ownerId: owner })}\n`,
    );
    const catalog = await open(join(root, 'catalog.ndjson'), 'wx', 0o600);
    try {
      await db.transaction('REPEATABLE READ', async (manager) => {
        await manager.query('SET TRANSACTION READ ONLY');
        const accounts: unknown[] = await manager.query(authorization, [
          owner,
          actor,
        ]);
        if (!accounts.length) throw new Error('La biblioteca no existe.');
        for (const [kind, query] of rows) {
          await manager.query(
            `DECLARE backup_rows NO SCROLL CURSOR FOR ${query}`,
            [owner],
          );
          for (;;) {
            const batch: Record<string, unknown>[] = await manager.query(
              'FETCH 32 FROM backup_rows',
            );
            if (!batch.length) break;
            for (const data of batch) {
              await catalog.writeFile(`${JSON.stringify({ kind, ...data })}\n`);
              if (kind === 'media') {
                const id = uuid.parse(data.id);
                const sha = hash.parse(data.sha256);
                await write(
                  `metadata/${id}.json`,
                  Readable.from([
                    `${JSON.stringify(data.metadata, null, 2)}\n`,
                  ]),
                );
                await write(
                  `originals/${sha}`,
                  (await openOriginal(storage, owner, sha)).stream,
                );
              }
            }
          }
          await manager.query('CLOSE backup_rows');
        }
      });
      await catalog.sync();
    } finally {
      await catalog.close();
    }
    await record(
      'catalog.ndjson',
      await digest(await readArtifact(root, 'catalog.ndjson', parent.dev)),
    );

    const sourceRoot = join(storage.root, 'sources');
    const ownerRoot = join(sourceRoot, owner);
    const ownerInfo = await lstat(ownerRoot).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      },
    );
    if (ownerInfo) {
      for (const dir of [sourceRoot, ownerRoot])
        await inspectDirectory(dir, sourceDev);
      for await (const folder of await opendir(ownerRoot)) {
        const id = uuid.parse(folder.name);
        await ensureDirectory(join(root, 'sources', id), parent.dev);
        await inspectDirectory(join(ownerRoot, id), sourceDev);
        for await (const file of await opendir(join(ownerRoot, id))) {
          const key = artifact.shape.path.parse(`sources/${id}/${file.name}`);
          await write(
            key,
            await readArtifact(
              storage.root,
              `sources/${owner}/${id}/${file.name}`,
              sourceDev,
            ),
          );
        }
        await syncDirectory(join(root, 'sources', id));
      }
    }
    await manifest.writeFile(`${JSON.stringify({ complete: count })}\n`);
    await manifest.sync();
  } finally {
    await manifest.close();
  }
  for (const folder of ['originals', 'metadata', 'sources'])
    await syncDirectory(join(root, folder));
  await rename(staging, join(root, 'manifest.ndjson'));
  await syncDirectory(root);
  return { files: count };
}

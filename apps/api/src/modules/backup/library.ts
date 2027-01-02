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

// The family (ecosystem) portable export adds the Documents catalog, the
// complete Home schema and the per-application access grants on top of the
// Photos catalog. Originals are shared through media_objects by SHA-256, so
// each physical file is written once.
// Keep PostgreSQL's microseconds on the portable timeline.
const timestamp = (column: 'deleted_at' | 'created_at') =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${column}`;
const deletedAt = timestamp('deleted_at');
const householdRows = [
  [
    'document_folder',
    `WITH RECURSIVE tree AS (
      SELECT id, parent_id, application, name, description, created_at, updated_at, 0 AS depth
      FROM album_folders WHERE owner_id = $1 AND application = 'documents' AND parent_id IS NULL
      UNION ALL
      SELECT folder.id, folder.parent_id, folder.application, folder.name, folder.description,
        folder.created_at, folder.updated_at, tree.depth + 1
      FROM tree JOIN album_folders folder ON folder.owner_id = $1 AND folder.application = 'documents'
        AND folder.parent_id = tree.id
    ) SELECT id, parent_id, application, name, description, created_at, updated_at FROM tree ORDER BY depth, id`,
  ],
  [
    'document',
    `SELECT item.id, item.sha256, item.folder_id, item.submitted_by, item.upload_id, item.original_name,
      item.mime, object.size_bytes::text AS size_bytes, item.source_path, item.name, item.description,
      to_char(item.document_date, 'YYYY-MM-DD') AS document_date, item.tags, item.state, item.created_at, item.updated_at, item.archived_at, item.trashed_at,
      to_char(item.expires_on, 'YYYY-MM-DD') AS expires_on, item.organization, item.organized_at,
      item.annex_of, item.annex_kind, item.annex_label, item.annex_position
      FROM documents item JOIN media_objects object ON object.owner_id=item.owner_id AND object.sha256=item.sha256
      WHERE item.owner_id = $1 ORDER BY item.annex_of IS NOT NULL, item.id`,
  ],
  [
    'document_processing',
    `SELECT job.document_id, job.status, job.page_count, job.content, job.text_status, job.total_pages
      FROM document_processing job JOIN documents item ON item.id=job.document_id AND item.owner_id=$1
      ORDER BY job.document_id`,
  ],
  [
    'document_favorite',
    `SELECT favorite.document_id, favorite.user_id FROM document_favorites favorite
      JOIN documents item ON item.id=favorite.document_id AND item.owner_id=$1
      ORDER BY favorite.document_id, favorite.user_id`,
  ],
  [
    'document_removal',
    `SELECT request.document_id, request.user_id, request.state, request.created_at FROM document_removals request
      JOIN documents item ON item.id=request.document_id AND item.owner_id=$1
      ORDER BY request.document_id, request.user_id`,
  ],
  [
    'document_link',
    `SELECT link.first_id,link.second_id,link.kind AS relation,link.note FROM public.document_links link
      JOIN public.documents a ON a.id=link.first_id AND a.owner_id=$1
      JOIN public.documents b ON b.id=link.second_id AND b.owner_id=$1 ORDER BY link.first_id,link.second_id`,
  ],
  [
    'document_history',
    `SELECT event.document_id, event.actor_id, event.effective_id, event.action, event.created_at
      FROM document_history event JOIN documents item ON item.id=event.document_id AND item.owner_id=$1
      ORDER BY event.id`,
  ],
  [
    'document_folder_retirement',
    'SELECT folder_id, root_id, actor_id, retired_at FROM document_folder_retirements WHERE owner_id = $1 ORDER BY folder_id',
  ],
  [
    'application_access',
    `SELECT access.user_id, access.application, access.enabled FROM application_access access
      JOIN family_members member ON member.user_id=access.user_id
      JOIN libraries library ON library.id=member.library_id AND library.id=$1
      ORDER BY access.user_id, access.application`,
  ],
  ['home_setting', 'SELECT currency FROM home.settings WHERE owner_id = $1'],
  [
    'home_account',
    `SELECT id,name,account_kind,currency,country,opening_balance::text,${deletedAt} FROM home.accounts WHERE owner_id=$1 ORDER BY id`,
  ],
  [
    'home_transfer',
    `SELECT id,source_id,destination_id,to_char(day,'YYYY-MM-DD') AS day,source_amount::text,destination_amount::text,
      trim_scale(rate)::text AS rate,to_char(rate_day,'YYYY-MM-DD') AS rate_day,fee::text,notes,actor_id,effective_id,${deletedAt}
      FROM home.transfers WHERE owner_id=$1 ORDER BY id`,
  ],
  [
    'home_debt',
    `SELECT id,name,creditor,country,currency,principal::text,installment::text,to_char(due,'YYYY-MM-DD') AS due,notes,document_id,${deletedAt}
      FROM home.debts WHERE owner_id=$1 ORDER BY id`,
  ],
  [
    'home_debt_payment',
    `SELECT id,debt_id,account_id,to_char(day,'YYYY-MM-DD') AS day,principal::text,interest::text,fee::text,notes,
      actor_id,effective_id,replaces_id,${deletedAt} FROM home.debt_payments WHERE owner_id=$1 ORDER BY id`,
  ],
  [
    'home_category',
    'SELECT id, name, deleted_at FROM home.categories WHERE owner_id = $1 ORDER BY id',
  ],
  [
    'home_recipe',
    `SELECT id, name, description, servings, minutes, category, tags, steps, notes, ingredients,
      picture_id, favorite, deleted_at, (SELECT image FROM home.recipe_images
        WHERE owner_id=recipe.owner_id AND recipe_id=recipe.id) AS image
      FROM home.recipes recipe WHERE owner_id = $1 ORDER BY id`,
  ],
  [
    'home_meal',
    `SELECT id, title, to_char(day, 'YYYY-MM-DD') AS day, slot, slot_label, recipe_id, servings, notes, favorite, deleted_at
      FROM home.meals WHERE owner_id = $1 ORDER BY day, id`,
  ],
  [
    'home_shopping_list',
    'SELECT id, name, deleted_at FROM home.shopping_lists WHERE owner_id = $1 ORDER BY id',
  ],
  [
    'home_shopping_item',
    'SELECT id, list_id, name, quantity, unit, category, bought, generation_key, deleted_at FROM home.shopping_items WHERE owner_id = $1 ORDER BY list_id, id',
  ],
  [
    'home_bill',
    `SELECT id, series_id, name, category_id, provider, amount::text AS amount, period,
        expected_amount::text AS expected_amount,amount_type,reminder_days,received::text AS received,cancelled,customized,external_payment,scheduled_due::text AS scheduled_due,schedule,
      to_char(issued, 'YYYY-MM-DD') AS issued, to_char(due, 'YYYY-MM-DD') AS due, to_char(paid, 'YYYY-MM-DD') AS paid,
      notes, document_id, recurrence, repeat_day, generated_from,${deletedAt},country,currency FROM home.bills
      WHERE owner_id = $1 ORDER BY due, id`,
  ],
  [
    'home_movement',
    `SELECT id, kind AS movement_kind, to_char(day, 'YYYY-MM-DD') AS day, amount::text AS amount, category_id, description, method, notes,
      document_id, bill_id, actor_id, effective_id,${deletedAt},country,currency,account_id,debt_payment_id,debt_principal::text FROM home.movements
      WHERE owner_id = $1 ORDER BY day, id`,
  ],
  [
    'home_budget',
    `SELECT id, to_char(month, 'YYYY-MM-DD') AS month, category_id, amount::text AS amount,${deletedAt},country,currency
      FROM home.budgets WHERE owner_id = $1 ORDER BY month, id`,
  ],
  [
    'home_goal',
    `SELECT id, name, description, target::text AS target, to_char(due, 'YYYY-MM-DD') AS due, icon, status,${deletedAt},country,currency
      FROM home.goals WHERE owner_id = $1 ORDER BY id`,
  ],
  [
    'home_contribution',
    `SELECT id, goal_id, amount::text AS amount, to_char(day, 'YYYY-MM-DD') AS day, notes, kind AS contribution_kind, actor_id, effective_id, deleted_at
      FROM home.contributions WHERE owner_id = $1 ORDER BY day, id`,
  ],
  [
    'home_event',
    `SELECT id, title, to_char(day, 'YYYY-MM-DD') AS day, notes, deleted_at
      FROM home.events WHERE owner_id = $1 ORDER BY day, id`,
  ],
  [
    'home_activity',
    `SELECT entity, resource_id, operation, actor_id, effective_id, ${timestamp('created_at')} FROM home.activity WHERE owner_id = $1 ORDER BY id`,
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
  const family = Boolean(actor);
  const written = new Set<string>();
  const record = async (
    path: string,
    result: { bytes: number; sha256: string },
  ) => {
    await manifest.writeFile(`${JSON.stringify({ path, ...result })}\n`);
    count++;
  };
  const write = async (key: string, stream: Readable) => {
    artifact.shape.path.parse(key);
    if (written.has(key)) {
      stream.destroy();
      return;
    }
    written.add(key);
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
      `${JSON.stringify(
        family
          ? { version: 2, ownerId: owner, scope: 'family' }
          : { version: 1, ownerId: owner },
      )}\n`,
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
        for (const [kind, query] of family
          ? ([...rows, ...householdRows] as readonly (readonly [
              string,
              string,
            ])[])
          : (rows as readonly (readonly [string, string])[])) {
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
              if (kind === 'document')
                await write(
                  `originals/${hash.parse(data.sha256)}`,
                  (await openOriginal(storage, owner, hash.parse(data.sha256)))
                    .stream,
                );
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

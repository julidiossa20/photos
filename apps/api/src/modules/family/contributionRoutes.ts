import type { Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { parseInput } from '../../middlewares/validation.js';
import { currentUser } from '../auth/session-middleware.js';
import { sendDerivative } from '../media/delivery.js';
import type { StorageSettings } from '../storage/volume.js';
import { requireRoot } from './permissions.js';

import {
  distinctResourceIds as ids,
  derivativeQuery,
  derivativeKind,
  publishedReference,
  ownPreviewContext,
  key,
  unavailable,
  familyOwner,
  adminTransaction,
  audit,
} from './routeSupport.js';
export function registerFamilyContributions(
  router: Router,
  db: DataSource,
  storage?: StorageSettings,
) {
  router.get('/my-contributions', async (req, res) => {
    const { before } = parseInput(
      z.strictObject({ before: z.uuid().optional() }),
      req.query,
    );
    const items = await db.transaction(async (manager) => {
      const owner = await familyOwner(manager);
      const actor = await ownPreviewContext(manager, owner, res.locals);
      return manager.query(
        `SELECT intake.id, intake.title, intake.state, intake.submitted_at AS "submittedAt",
          item.metadata->>'kind' AS kind, COALESCE(job.status = 'ready' AND intake.state <> 'rejected' AND item.trashed_at IS NULL, false) AS ready
        FROM family_contributions intake LEFT JOIN media item ON (item.owner_id,item.id) = (intake.owner_id,intake.media_id)
        LEFT JOIN processing_jobs job ON (job.owner_id,job.media_id) = (item.owner_id,item.id)
        WHERE intake.owner_id = $1 AND intake.user_id = $2 AND ($3::uuid IS NULL OR intake.id < $3)
        ORDER BY intake.id DESC LIMIT 25`,
        [owner, actor, before ?? null],
      );
    });
    res.json({
      items: items.slice(0, 24),
      next: items.length > 24 ? items[23].id : null,
    });
  });

  for (const [path, table] of [
    ['/my-removals/:id/preview', 'family_removals'],
    ['/my-contributions/:id/preview', 'family_contributions'],
  ] as const) {
    router.get(path, async (req, res) => {
      const { id } = parseInput(key, req.params);
      const kind = derivativeKind(parseInput(derivativeQuery, req.query));
      if (!storage) throw unavailable();
      const owner = await familyOwner(db);
      const photo = await db.transaction(async (manager) => {
        const actor = await ownPreviewContext(manager, owner, res.locals);
        const rule =
          table === 'family_removals'
            ? `item.contribution_state = 'published' ${publishedReference}
            AND NOT EXISTS (SELECT 1 FROM family_removals hidden
              WHERE hidden.owner_id = item.owner_id AND hidden.media_id = item.id
                AND hidden.user_id = $2 AND hidden.hidden AND hidden.id <> request.id)`
            : `((request.state = 'pending') OR (
              request.state = 'published' AND item.contribution_state = 'published' ${publishedReference}
              AND NOT EXISTS (SELECT 1 FROM family_removals hidden
                WHERE hidden.owner_id = item.owner_id AND hidden.media_id = item.id
                  AND hidden.user_id = $2 AND hidden.hidden)))`;
        const [item] = await manager.query(
          `SELECT item.id FROM ${table} request JOIN media item
              ON (item.owner_id,item.id) = (request.owner_id,request.media_id)
            WHERE request.owner_id = $1 AND request.user_id = $2 AND request.id = $3
              AND item.trashed_at IS NULL AND (${rule})`,
          [owner, actor, id],
        );
        if (!item) throw unavailable();
        return item.id as string;
      });
      await sendDerivative(req, res, storage, owner, photo, kind, unavailable);
    });
  }

  router.get('/tree', async (_req, res) => {
    res.json(
      await adminTransaction(db, res.locals, async (manager, owner) => ({
        folders: await manager.query(
          'SELECT id, parent_id AS "parentId", name FROM album_folders WHERE owner_id = $1 AND application=\'photos\' ORDER BY name,id',
          [owner],
        ),
        albums: await manager.query(
          'SELECT id, folder_id AS "folderId", name, rules IS NOT NULL AS smart FROM albums WHERE owner_id = $1 ORDER BY name,id',
          [owner],
        ),
      })),
    );
  });
  router.post('/destinations/audience', async (req, res) => {
    const ids = z.array(z.uuid()).max(500).default([]);
    const { folders, albums } = parseInput(
      z.strictObject({ folders: ids, albums: ids }),
      req.body,
    );
    const audience = await adminTransaction(
      db,
      res.locals,
      async (manager, owner) => {
        const [counts] = await manager.query(
          `WITH RECURSIVE tree AS (
          SELECT id, id AS root FROM album_folders WHERE owner_id = $1 AND parent_id IS NULL AND application='photos'
          UNION ALL SELECT child.id, tree.root FROM album_folders child JOIN tree ON child.parent_id = tree.id
            WHERE child.owner_id = $1
        ), roots AS (
          SELECT root FROM tree WHERE id = ANY($2::uuid[])
          UNION SELECT root FROM tree JOIN albums album ON album.folder_id = tree.id
            WHERE album.owner_id = $1 AND album.id = ANY($3::uuid[]) AND album.rules IS NULL
        )
        SELECT count(DISTINCT member.user_id)::integer AS viewers,
          count(DISTINCT member.user_id) FILTER (WHERE permission.level = 'organize')::integer AS organizers
        FROM roots JOIN family_root_permissions permission ON permission.folder_id = roots.root AND permission.owner_id = $1
        JOIN family_members member ON member.library_id = $1 AND member.user_id = permission.user_id
        JOIN users account ON account.id = member.user_id
        WHERE member.accepted AND account.state = 'active' AND NOT account.password_temporary`,
          [owner, folders, albums],
        );
        return counts;
      },
    );
    res.json(audience);
  });

  router.get('/contributions', async (req, res) => {
    const { before, person, from, processing } = parseInput(
      z.strictObject({
        before: z.uuid().optional(),
        person: z.string().trim().max(80).optional(),
        from: z.iso.date().optional(),
        processing: z
          .enum(['pending', 'running', 'ready', 'failed'])
          .optional(),
      }),
      req.query,
    );
    res.json(
      await adminTransaction(db, res.locals, async (manager, owner) => {
        const rows = await manager.query(
          `SELECT intake.id, intake.title, item.metadata->>'kind' AS kind, account.name AS author,
          job.status = 'ready' AS ready, intake.suggested_folders AS "suggestedFolders",
          intake.submitted_at AS "submittedAt", job.status AS "processingStatus"
        FROM family_contributions intake JOIN media item ON item.owner_id = intake.owner_id AND item.id = intake.media_id
        LEFT JOIN users account ON account.id = intake.user_id
        LEFT JOIN processing_jobs job ON job.owner_id = item.owner_id AND job.media_id = item.id
        WHERE intake.owner_id = $1 AND intake.state = 'pending' AND ($2::uuid IS NULL OR intake.id < $2)
          AND ($3::text IS NULL OR strpos(lower(account.name), lower($3)) > 0)
          AND ($4::date IS NULL OR intake.submitted_at >= $4::date)
          AND ($5::text IS NULL OR COALESCE(job.status, 'pending') = $5)
        ORDER BY intake.id DESC LIMIT 25`,
          [
            owner,
            before ?? null,
            person ?? null,
            from ?? null,
            processing ?? null,
          ],
        );
        return {
          items: rows.slice(0, 24),
          next: rows.length > 24 ? rows[23].id : null,
        };
      }),
    );
  });

  router.get('/contributions/:id/preview', async (req, res) => {
    const { id } = parseInput(key, req.params);
    const kind = derivativeKind(parseInput(derivativeQuery, req.query));
    const { owner, photo } = await adminTransaction(
      db,
      res.locals,
      async (manager, owner) => {
        const [row] = await manager.query(
          `SELECT media_id FROM family_contributions WHERE owner_id = $1 AND id = $2 AND state = 'pending'`,
          [owner, id],
        );
        if (!row) throw unavailable();
        return { owner, photo: row.media_id as string };
      },
    );
    if (!storage) throw unavailable();
    await sendDerivative(req, res, storage, owner, photo, kind, unavailable);
  });

  router.post('/contributions/review', async (req, res) => {
    const data = parseInput(
      z.strictObject({
        ids: ids.refine((value) => value.length > 0),
        action: z.enum(['approve', 'reject']),
        folders: ids.default([]),
        albums: ids.default([]),
        confirm: z.literal(true),
      }),
      req.body,
    );
    const actor = currentUser(res.locals).id;
    const approved = data.action === 'approve';
    await adminTransaction(db, res.locals, async (manager, owner) => {
      const entries: {
        id: string;
        media_id: string;
        trashed_at: Date | null;
      }[] = await manager.query(
        `SELECT intake.id,intake.media_id,item.trashed_at FROM family_contributions intake
        JOIN media item ON item.owner_id = intake.owner_id AND item.id = intake.media_id
        WHERE intake.owner_id = $1 AND intake.id = ANY($2::uuid[]) AND intake.state = 'pending' FOR UPDATE OF intake,item`,
        [owner, data.ids],
      );
      if (entries.length !== data.ids.length) throw unavailable();
      if (approved) {
        if (entries.some(({ trashed_at }) => trashed_at))
          throw new HttpError(
            409,
            'MEDIA_TRASHED',
            'Restaura la fotografía antes de aprobar la aportación.',
          );
        for (const id of data.folders)
          await requireRoot(manager, owner, id, 'photos');
        const albums = await manager.query(
          'SELECT id FROM albums WHERE owner_id = $1 AND id = ANY($2::uuid[]) AND rules IS NULL',
          [owner, data.albums],
        );
        if (albums.length !== data.albums.length) throw unavailable();
        const photos = [...new Set(entries.map(({ media_id }) => media_id))];
        await manager.query(
          `INSERT INTO family_folder_media (owner_id,folder_id,media_id)
           SELECT $1,folder,photo FROM unnest($2::uuid[]) folder CROSS JOIN unnest($3::uuid[]) photo ON CONFLICT DO NOTHING`,
          [owner, data.folders, photos],
        );
        await manager.query(
          `INSERT INTO album_media (owner_id,album_id,media_id)
           SELECT $1,album,photo FROM unnest($2::uuid[]) album CROSS JOIN unnest($3::uuid[]) photo ON CONFLICT DO NOTHING`,
          [owner, data.albums, photos],
        );
        await manager.query(
          "UPDATE media SET contribution_state = 'published' WHERE owner_id = $1 AND id = ANY($2::uuid[])",
          [owner, photos],
        );
      }
      await manager.query(
        `UPDATE family_contributions intake SET state = $3, decided_at = now(), decided_by = $4,
          approved_folders = $5, approved_albums = $6,
          processing_status = (SELECT status FROM processing_jobs WHERE owner_id = $1 AND media_id = intake.media_id)
          WHERE owner_id = $1 AND id = ANY($2::uuid[])`,
        [
          owner,
          data.ids,
          approved ? 'published' : 'rejected',
          actor,
          approved ? data.folders : [],
          approved ? data.albums : [],
        ],
      );
      for (const entry of entries)
        await audit(
          manager,
          owner,
          actor,
          entry.id,
          approved ? 'contribution_approved' : 'contribution_rejected',
        );
    });
    res.sendStatus(204);
  });

  router.post('/references', async (req, res) => {
    const data = parseInput(
      z.strictObject({
        photos: ids.refine((value) => value.length > 0),
        folders: ids.refine((value) => value.length > 0),
        confirm: z.literal(true),
      }),
      req.body,
    );
    await adminTransaction(db, res.locals, async (manager, owner) => {
      const photos = await manager.query(
        "SELECT id FROM media WHERE owner_id = $1 AND id = ANY($2::uuid[]) AND contribution_state = 'published' AND trashed_at IS NULL",
        [owner, data.photos],
      );
      if (photos.length !== data.photos.length) throw unavailable();
      for (const folder of data.folders)
        await requireRoot(manager, owner, folder, 'photos');
      await manager.query(
        `WITH inserted AS (
          INSERT INTO family_folder_media (owner_id,folder_id,media_id)
          SELECT $1,folder,photo FROM unnest($2::uuid[]) folder CROSS JOIN unnest($3::uuid[]) photo
          ON CONFLICT DO NOTHING RETURNING folder_id, media_id
        ) INSERT INTO media_metadata_history (id, owner_id, media_id, actor_id, changes)
          SELECT gen_random_uuid(), $1, media_id, $4,
            jsonb_build_object('referenceAdded', jsonb_build_object('before', NULL, 'after',
              jsonb_build_object('id',folder_id,'name',folder.name,'kind','folder')))
          FROM inserted JOIN album_folders folder ON folder.owner_id=$1 AND folder.id=inserted.folder_id`,
        [owner, data.folders, data.photos, currentUser(res.locals).id],
      );
      await audit(
        manager,
        owner,
        currentUser(res.locals).id,
        null,
        'references_shared',
      );
    });
    res.sendStatus(204);
  });
}

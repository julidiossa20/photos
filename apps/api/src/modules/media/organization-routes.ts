import {
  mediaSearchSchema,
  mediaTagInputSchema,
  metadataBatchSchema,
  metadataReviewSchema,
  tagRemovalSchema,
} from '@photos/shared';
import type { Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { createRateLimiter } from '../../middlewares/rate-limit.js';
import { parseInput } from '../../middlewares/validation.js';
import { currentUser } from '../auth/session-middleware.js';
import {
  currentFamily,
  libraryOwner,
  requireFamilyAdministrator,
} from '../family/scope.js';
import type { StorageSettings } from '../storage/volume.js';
import { recordMediaActivity } from './activity.js';
import { findMedia } from './catalog.js';
import {
  applyMetadataBatch,
  readMediaOrganization,
  reviewMetadata,
} from './metadata-batch.js';
import { mountPresentations } from './presentations.js';
import { reviewSuggestions } from './review-suggestions.js';
import { mediaSearchConditions } from './search.js';
import { deleteTag, listTags, previewTagRemoval, saveTag } from './tags.js';
import { libraryVisibility } from './timeline.js';

const params = z.strictObject({ id: z.uuid() });
const empty = z.strictObject({});
const tagQuery = z.strictObject({
  q: z.string().trim().max(80).default(''),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

export const mediaRequestLimit = (limit: number) =>
  createRateLimiter({
    windowMs: 60_000,
    limit,
    keyGenerator: (_req, res) => currentUser(res.locals).id,
  });

export function mountMediaOrganization(
  router: Router,
  db: DataSource,
  storage: StorageSettings,
) {
  const tagListing = mediaRequestLimit(60);
  const tagWrites = mediaRequestLimit(30);
  const tagRemoval = mediaRequestLimit(10);
  const batchReview = mediaRequestLimit(30);
  const batchWrites = mediaRequestLimit(20);
  router.get('/suggestions', mediaRequestLimit(30), async (req, res) => {
    requireFamilyAdministrator();
    const { category, offset } = parseInput(
      z.strictObject({
        category: z
          .enum([
            'duplicate',
            'similar',
            'burst',
            'version',
            'screenshot',
            'blurry',
            'meme',
          ])
          .default('similar'),
        offset: z.coerce.number().int().min(0).default(0),
      }),
      req.query,
    );
    res
      .set('Cache-Control', 'private, no-store')
      .json(
        await reviewSuggestions(db, libraryOwner(res.locals), category, offset),
      );
  });
  router.post('/suggestions/review', batchWrites, async (req, res) => {
    requireFamilyAdministrator();
    const { category, signature } = parseInput(
      z.strictObject({
        category: z.enum([
          'duplicate',
          'similar',
          'burst',
          'version',
          'screenshot',
          'blurry',
          'meme',
        ]),
        signature: z.string().regex(/^[a-f0-9]{64}$/),
      }),
      req.body,
    );
    await db.query(
      'INSERT INTO public.library_decisions(owner_id,category,signature) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
      [libraryOwner(res.locals), category, signature],
    );
    res.status(204).end();
  });
  mountPresentations(router, db, storage);
  router.get('/tags', tagListing, async (req, res) => {
    const { q, offset } = parseInput(tagQuery, req.query);
    res.json(await listTags(db, libraryOwner(res.locals), q, offset));
  });
  router.post('/tags', tagWrites, async (req, res) => {
    const { name } = parseInput(mediaTagInputSchema, req.body);
    res.status(201).json(await saveTag(db, libraryOwner(res.locals), name));
  });
  router.patch('/tags/:id', tagWrites, async (req, res) => {
    const { id } = parseInput(params, req.params);
    const { name } = parseInput(mediaTagInputSchema, req.body);
    res.json(await saveTag(db, libraryOwner(res.locals), name, id));
  });
  router.get('/tags/:id/removal', tagRemoval, async (req, res) => {
    requireFamilyAdministrator();
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    res.json(await previewTagRemoval(db, libraryOwner(res.locals), id));
  });
  router.post('/tags/:id/remove', tagRemoval, async (req, res) => {
    requireFamilyAdministrator();
    const { id } = parseInput(params, req.params);
    const { confirmation } = parseInput(tagRemovalSchema, req.body);
    await deleteTag(db, libraryOwner(res.locals), id, confirmation);
    res.status(204).end();
  });
  router.post('/metadata/review', batchReview, async (req, res) => {
    const { ids } = parseInput(metadataReviewSchema, req.body);
    res.json(await reviewMetadata(db, libraryOwner(res.locals), ids));
  });
  router.post('/metadata/batch', batchWrites, async (req, res) => {
    const batch = parseInput(metadataBatchSchema, req.body);
    res.json(
      await applyMetadataBatch(db, storage, libraryOwner(res.locals), batch),
    );
  });
  router.get('/:id/references', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    const owner = libraryOwner(res.locals);
    await findMedia(db, owner, id);
    const admin = currentFamily()?.role === 'administrator';
    const smartAlbums: { id: string; rules: unknown }[] = await db.query(
      'SELECT id,rules FROM albums WHERE owner_id=$1 AND rules IS NOT NULL ORDER BY id',
      [owner],
    );
    const parameters = [owner, id];
    const bind = (value: string) => `$${parameters.push(value)}`;
    const smartMatches = smartAlbums.map(
      (album) =>
        `(album.id=${bind(album.id)}::uuid AND ${[
          libraryVisibility,
          ...mediaSearchConditions(mediaSearchSchema.parse(album.rules), bind),
          ...(admin
            ? []
            : [
                'family_scope.media_in_root(item.id,family_scope.root(album.folder_id))',
              ]),
        ].join(' AND ')})`,
    );
    res.json(
      await db.query(
        `WITH RECURSIVE tree AS (
        SELECT id, ARRAY[jsonb_build_object('id',id,'name',name)] AS path FROM album_folders
        WHERE owner_id = $1 AND parent_id IS NULL
        UNION ALL
        SELECT child.id, parent.path || jsonb_build_object('id',child.id,'name',child.name)
        FROM album_folders child JOIN tree parent ON child.parent_id = parent.id WHERE child.owner_id = $1
      )
      SELECT tree.id, 'folder' AS kind, tree.path, false AS smart, ${admin ? 'true' : 'false'} AS "canRemove" FROM family_folder_media direct JOIN tree ON tree.id = direct.folder_id
      WHERE direct.owner_id = $1 AND direct.media_id = $2
      UNION ALL
      SELECT album.id, 'album', COALESCE(tree.path, '{}') || jsonb_build_object('id',album.id,'name',album.name), album.rules IS NOT NULL, album.rules IS NULL AND family_scope.album_writable(album.id)
      FROM album_media link JOIN albums album ON (album.owner_id,album.id) = (link.owner_id,link.album_id)
      LEFT JOIN tree ON tree.id = album.folder_id WHERE link.owner_id = $1 AND link.media_id = $2
      ${
        smartMatches.length
          ? `UNION
        SELECT album.id,'album',COALESCE(tree.path,'{}') || jsonb_build_object('id',album.id,'name',album.name),true,false
        FROM albums album LEFT JOIN tree ON tree.id=album.folder_id JOIN media item ON item.owner_id=album.owner_id
        WHERE album.owner_id=$1 AND item.id=$2 AND (${smartMatches.join(' OR ')})`
          : ''
      }
      ORDER BY kind, id`,
        parameters,
      ),
    );
  });
  router.post(
    '/:id/folder-reference',
    mediaRequestLimit(60),
    async (req, res) => {
      requireFamilyAdministrator();
      const { id } = parseInput(params, req.params);
      parseInput(empty, req.query);
      const { folder, action } = parseInput(
        z.strictObject({ folder: z.uuid(), action: z.enum(['add', 'remove']) }),
        req.body,
      );
      const owner = libraryOwner(res.locals);
      await db.transaction(async (manager) => {
        const [target] = await manager.query(
          `SELECT folder.name FROM album_folders folder JOIN media item ON item.owner_id=folder.owner_id
          WHERE folder.owner_id=$1 AND folder.id=$2 AND item.id=$3 AND item.trashed_at IS NULL`,
          [owner, folder, id],
        );
        if (!target)
          throw new HttpError(
            404,
            'REFERENCE_NOT_FOUND',
            'No se encontró el destino o el recuerdo.',
          );
        const mutation =
          action === 'add'
            ? 'INSERT INTO public.family_folder_media (owner_id,folder_id,media_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING'
            : 'DELETE FROM public.family_folder_media WHERE owner_id=$1 AND folder_id=$2 AND media_id=$3';
        const rows: unknown[] = await manager.query(
          `WITH changed AS (${mutation} RETURNING media_id) SELECT media_id FROM changed`,
          [owner, folder, id],
        );
        if (rows.length)
          await recordMediaActivity(
            manager,
            owner,
            [id],
            action === 'add' ? 'referenceAdded' : 'referenceRemoved',
            action === 'remove'
              ? { name: target.name, id: folder, kind: 'folder' }
              : null,
            action === 'add'
              ? { name: target.name, id: folder, kind: 'folder' }
              : null,
          );
      });
      res.sendStatus(204);
    },
  );
  router.get('/:id/origin', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    const owner = libraryOwner(res.locals);
    await findMedia(db, owner, id);
    const [item] = await db.query(
      `SELECT metadata->>'importedAt' AS "importedAt" FROM media WHERE owner_id = $1 AND id = $2`,
      [owner, id],
    );
    if (currentFamily()?.role !== 'administrator') {
      res.json({ importedAt: item?.importedAt ?? null, sources: [] });
      return;
    }
    const sources = await db.query(
      `SELECT source.id, source.metadata->>'originalName' AS "originalName",
        source.metadata->>'importedAt' AS "importedAt", source.metadata->'capturedAt'->>'source' AS "captureSource",
        source.metadata->>'mime' AS mime, source.metadata->>'sha256' AS sha256,
        entry.source_path AS "relativePath", COALESCE(author.name, contributor.name) AS actor, approver.name AS approver, contribution.decided_at AS "approvedAt",
        CASE WHEN source.source_key LIKE 'member:%' THEN 'contribution' ELSE split_part(source.source_key, ':', 1) END AS method,
        CASE WHEN source.source_key LIKE 'takeout:%' THEN split_part(source.source_key, ':', 2) END AS "importId"
      FROM media_sources source LEFT JOIN users author ON author.id = source.imported_by
      LEFT JOIN LATERAL (
        SELECT item.source_path FROM import_entries item
        WHERE item.owner_id = source.owner_id AND item.media_id = source.media_id
          AND item.job_id = CASE WHEN source.source_key ~ '^takeout:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}:[0-9a-f]{64}$'
            THEN split_part(source.source_key, ':', 2)::uuid END
          AND encode(sha256(convert_to(item.part::text || ':' || item.source_path, 'UTF8')), 'hex') = split_part(source.source_key, ':', 3)
          AND left(item.source_path, 1) NOT IN ('/', chr(92))
          AND item.source_path !~ '^[A-Za-z]:'
        LIMIT 1
      ) entry ON true
      LEFT JOIN family_contributions contribution ON contribution.owner_id = source.owner_id
        AND contribution.media_id = source.media_id AND contribution.state = 'published'
        AND source.source_key = 'member:' || contribution.user_id::text || ':' || contribution.source_key
      LEFT JOIN users contributor ON contributor.id = contribution.user_id
      LEFT JOIN users approver ON approver.id = contribution.decided_by
      WHERE source.owner_id = $1 AND source.media_id = $2
      ORDER BY source.metadata->>'importedAt' DESC NULLS LAST, source.id LIMIT 50`,
      [owner, id],
    );
    res.json({ importedAt: item?.importedAt ?? null, sources });
  });
  router.get('/:id/activity', async (req, res) => {
    const { id } = parseInput(params, req.params);
    const { offset } = parseInput(
      z.strictObject({ offset: tagQuery.shape.offset }),
      req.query,
    );
    const owner = libraryOwner(res.locals);
    const admin = currentFamily()?.role === 'administrator';
    await findMedia(db, owner, id);
    const rows = await db.query(
      `WITH events AS (
        SELECT history.id::text, history.changed_at AS at,
          CASE WHEN history.changes ? 'trash' THEN CASE WHEN history.changes->'trash'->'after' = 'null'::jsonb THEN 'restored' ELSE 'trashed' END
            WHEN history.changes ? 'referenceAdded' THEN 'referenceAdded'
            WHEN history.changes ? 'referenceRemoved' THEN 'referenceRemoved'
            WHEN history.changes ? 'organizationMoved' THEN 'organizationMoved'
            WHEN history.changes ? 'groupCreated' THEN 'groupCreated'
            WHEN history.changes ? 'groupRepresentative' THEN 'groupRepresentative'
            WHEN history.changes ? 'groupRemoved' THEN 'groupRemoved'
            ELSE 'metadata' END AS action,
          CASE WHEN $3 THEN account.name END AS actor, ARRAY(SELECT jsonb_object_keys(history.changes - ARRAY['trash','referenceAdded','referenceRemoved','organizationMoved','groupCreated','groupRepresentative','groupRemoved'])) AS fields,
          CASE WHEN $3 THEN (SELECT jsonb_object_agg(field, change) FROM jsonb_each(history.changes) AS edit(field, change)
            WHERE field IN ('title', 'description', 'tags', 'captureDate', 'location', 'referenceAdded', 'referenceRemoved', 'organizationMoved', 'archived')) END AS changes
        FROM media_metadata_history history LEFT JOIN users account ON account.id = history.actor_id
        WHERE history.owner_id = $1 AND history.media_id = $2 AND ($3 OR NOT (history.changes ?| ARRAY['referenceAdded','referenceRemoved','organizationMoved','groupCreated','groupRepresentative','groupRemoved']))
        UNION ALL
        SELECT source.id::text, (source.metadata->>'importedAt')::timestamptz, 'incorporated', account.name, '{}', NULL
        FROM media_sources source LEFT JOIN users account ON account.id = source.imported_by
        WHERE $3 AND source.owner_id = $1 AND source.media_id = $2 AND source.metadata->>'importedAt' IS NOT NULL
        UNION ALL
        SELECT 'approval-' || intake.id::text, intake.decided_at, 'approved', account.name, '{}', NULL
        FROM family_contributions intake LEFT JOIN users account ON account.id = intake.decided_by
        WHERE $3 AND intake.owner_id = $1 AND intake.media_id = $2 AND intake.state = 'published' AND intake.decided_at IS NOT NULL
        UNION ALL
        SELECT 'removal-' || removal.id::text, removal.requested_at, 'removal_requested', account.name, '{}', NULL
        FROM family_removals removal LEFT JOIN users account ON account.id = removal.user_id
        WHERE $3 AND removal.owner_id = $1 AND removal.media_id = $2
        UNION ALL
        SELECT 'decision-' || removal.id::text, removal.decided_at, 'removal_decided', account.name, '{}', NULL
        FROM family_removals removal LEFT JOIN users account ON account.id = removal.decided_by
        WHERE $3 AND removal.owner_id = $1 AND removal.media_id = $2 AND removal.decided_at IS NOT NULL
      )
      SELECT * FROM events ORDER BY at DESC, id LIMIT 21 OFFSET $4`,
      [owner, id, admin, offset],
    );
    res.json({
      items: rows.slice(0, 20),
      next: rows.length > 20 ? offset + 20 : null,
    });
  });
  router.get('/:id/access', async (req, res) => {
    requireFamilyAdministrator();
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    const owner = libraryOwner(res.locals);
    await findMedia(db, owner, id);
    res.json(
      await db.query(
        `WITH RECURSIVE tree AS (
        SELECT id, id AS root, name AS "rootName" FROM album_folders WHERE owner_id = $1 AND parent_id IS NULL
        UNION ALL SELECT child.id, parent.root, parent."rootName" FROM album_folders child JOIN tree parent
          ON child.parent_id = parent.id WHERE child.owner_id = $1
      ), roots AS (
        SELECT tree.root, tree."rootName" FROM family_folder_media direct JOIN tree ON direct.folder_id = tree.id
        WHERE direct.owner_id = $1 AND direct.media_id = $2
        UNION SELECT tree.root, tree."rootName" FROM album_media link JOIN albums album
          ON (album.owner_id,album.id) = (link.owner_id,link.album_id) AND album.rules IS NULL
          JOIN tree ON tree.id = album.folder_id WHERE link.owner_id = $1 AND link.media_id = $2
      ), audience AS (
        SELECT permission.user_id, jsonb_agg(jsonb_build_object('id',roots.root,'name',roots."rootName",'level',permission.level)
          ORDER BY roots."rootName",roots.root) AS folders
        FROM roots JOIN family_root_permissions permission ON permission.folder_id = roots.root AND permission.owner_id = $1
        GROUP BY permission.user_id
      ), hidden AS (
        SELECT user_id,bool_or(hidden) AS hidden,bool_or(state = 'pending') AS pending FROM family_removals
        WHERE owner_id = $1 AND media_id = $2 GROUP BY user_id
      )
      SELECT account.id, account.name, membership.role = 'administrator' AS administrator,
        COALESCE(audience.folders, '[]'::jsonb) AS folders, COALESCE(hidden.hidden, false) AS hidden,
        COALESCE(hidden.pending, false) AS pending, item.trashed_at IS NULL AND audience.folders IS NOT NULL
          AND NOT COALESCE(hidden.hidden, false) AS visible
      FROM family_members membership JOIN users account ON account.id = membership.user_id
      JOIN media item ON item.owner_id = membership.library_id AND item.id = $2
      LEFT JOIN audience ON audience.user_id = account.id LEFT JOIN hidden ON hidden.user_id = account.id
      WHERE membership.library_id = $1 AND membership.accepted AND account.state = 'active' AND NOT account.password_temporary
        AND (membership.role = 'administrator' OR audience.folders IS NOT NULL OR hidden.hidden OR hidden.pending)
      ORDER BY account.name,account.id`,
        [owner, id],
      ),
    );
  });
  router.get('/:id/metadata', async (req, res) => {
    const { id } = parseInput(params, req.params);
    const { edit } = parseInput(
      z.strictObject({ edit: z.literal('1').optional() }),
      req.query,
    );
    res.json(
      await readMediaOrganization(
        db,
        libraryOwner(res.locals),
        id,
        Boolean(edit),
      ),
    );
  });
}

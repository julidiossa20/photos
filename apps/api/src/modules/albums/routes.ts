import { randomUUID } from 'node:crypto';
import {
  type Album,
  albumInputSchema,
  albumUpdateSchema,
  type MediaSearch,
} from '@photos/shared';
import { Router } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput } from '../../middlewares/validation.js';
import type { AuthService } from '../auth/service.js';
import { authenticate } from '../auth/session-middleware.js';
import {
  requireOrganizeAlbum,
  requireOrganizeFolder,
} from '../family/permissions.js';
import {
  currentFamily,
  familyContext,
  libraryOwner,
  requireFamilyAdministrator,
} from '../family/scope.js';
import { recordMediaActivity } from '../media/activity.js';
import {
  albumQuery,
  noAlbum,
  readAlbum,
  smartAlbumMembership,
  smartAlbumStats,
} from './album-summary.js';
import { addAlbumItems } from './membership.js';
import {
  organizationMutation,
  requireFolder,
} from './organization-mutations.js';
import { mountOrganizationRoutes } from './organization-routes.js';

const params = z.strictObject({ id: z.uuid() });
const empty = z.strictObject({});
const membership = z.strictObject({
  action: z.enum(['add', 'remove']),
  ids: z
    .array(z.uuid())
    .min(1)
    .max(100)
    .transform((ids) => [...new Set(ids)]),
});
const originsQuery = `SELECT entry.job_id, entry.media_id,
  substring(entry.source_path FROM '(?i)^(?:Takeout/)?Google[  ](?:Fotos|Photos)/([^/]+)/') AS folder
  FROM import_entries entry
  JOIN media ON media.owner_id = entry.owner_id AND media.id = entry.media_id
  WHERE entry.owner_id = $1 AND entry.status = 'finished' AND media.trashed_at IS NULL`;
const annual = '^(Fotos del|Photos from) [0-9]{4}$';
const albumList = z.strictObject({
  manual: z.literal('1').optional(),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

async function validateRules(
  manager: EntityManager,
  owner: string,
  rules?: MediaSearch,
) {
  if (!rules?.tag && !rules?.inAlbum) return;
  const [references]: { valid: boolean }[] = await manager.query(
    `SELECT ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM media_tags WHERE owner_id = $1 AND id = $2))
      AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM albums WHERE owner_id = $1 AND id = $3 AND rules IS NULL)) AS valid`,
    [owner, rules.tag ?? null, rules.inAlbum ?? null],
  );
  if (!references?.valid)
    throw new HttpError(
      404,
      'SMART_ALBUM_RULE_REFERENCE',
      'No se encontró la etiqueta o el álbum de la regla.',
    );
}

export function albumRoutes(
  db: DataSource,
  auth: AuthService,
  config: Config,
  familyDb?: DataSource,
) {
  const router = Router();
  const csrfCheck = csrf(config);
  router.use(secureTransport(config), authenticate(auth), (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (
      req.method !== 'GET' &&
      req.method !== 'HEAD' &&
      !req.get('authorization')
    )
      csrfCheck(req, res, next);
    else next();
  });
  if (familyDb) router.use(familyContext(familyDb));

  mountOrganizationRoutes(router, db);

  router.get('/', async (req, res) => {
    const { manual, offset } = parseInput(albumList, req.query);
    const owner = libraryOwner(res.locals);
    res.json(
      await db.query(
        `${albumQuery} AND ($2::text IS NULL OR item.rules IS NULL)
          ORDER BY item.name, item.id LIMIT 200 OFFSET $3`,
        [owner, manual ?? null, offset],
      ),
    );
  });

  router.post('/', async (req, res) => {
    parseInput(empty, req.query);
    const data = parseInput(albumInputSchema, req.body);
    const id = randomUUID();
    const owner = libraryOwner(res.locals);
    await organizationMutation(db, owner, async (manager) => {
      await requireOrganizeFolder(manager, data.folderId);
      if (data.rules && currentFamily()?.role === 'reader')
        requireFamilyAdministrator();
      await requireFolder(manager, owner, data.folderId);
      await validateRules(manager, owner, data.rules);
      await manager.query(
        'INSERT INTO public.albums (id, owner_id, name, description, folder_id, rules) VALUES ($1, $2, $3, $4, $5, $6)',
        [
          id,
          owner,
          data.name,
          data.description ?? null,
          data.folderId ?? null,
          data.rules ?? null,
        ],
      );
    });
    const album: Album = {
      id,
      name: data.name,
      description: data.description ?? null,
      coverId: null,
      count: 0,
      folderId: data.folderId ?? null,
      ...(data.rules && {
        rules: data.rules,
        ...(await smartAlbumStats(db, owner, data.rules)),
      }),
    };
    res.status(201).json(album);
  });

  router.get('/origins', async (req, res) => {
    parseInput(empty, req.query);
    res.json(
      await db.query(
        `SELECT source.job_id AS "jobId", source.folder,
      count(DISTINCT source.media_id)::integer AS count FROM (${originsQuery}) source
      WHERE source.folder IS NOT NULL AND source.folder !~* $2
      GROUP BY source.job_id, source.folder ORDER BY source.folder, source.job_id LIMIT 100`,
        [libraryOwner(res.locals), annual],
      ),
    );
  });

  router.post('/origins', async (req, res) => {
    parseInput(empty, req.query);
    const data = parseInput(
      z.strictObject({
        jobId: z.uuid(),
        folder: z.string().min(1).max(1024),
        name: albumInputSchema.shape.name,
      }),
      req.body,
    );
    const owner = libraryOwner(res.locals);
    const id = randomUUID();
    const count = await db.transaction(async (manager) => {
      const members: { media_id: string }[] = await manager.query(
        `SELECT DISTINCT media_id FROM (${originsQuery}) source WHERE job_id = $2 AND folder = $3 AND folder !~* $4`,
        [owner, data.jobId, data.folder, annual],
      );
      if (!members.length)
        throw new HttpError(
          404,
          'SOURCE_GROUP_NOT_FOUND',
          'No se encontró la agrupación de origen.',
        );
      await manager.query(
        'INSERT INTO albums (id, owner_id, name) VALUES ($1, $2, $3)',
        [id, owner, data.name],
      );
      await manager.query(
        'INSERT INTO album_media (owner_id, album_id, media_id) SELECT $1, $2, unnest($3::uuid[])',
        [owner, id, members.map((item) => item.media_id)],
      );
      return members.length;
    });
    res
      .status(201)
      .json({ id, name: data.name, description: null, coverId: null, count });
  });

  router.get('/:id', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    res.json(await readAlbum(db, libraryOwner(res.locals), id));
  });

  router.patch('/:id', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    const changes = parseInput(albumUpdateSchema, req.body);
    const owner = libraryOwner(res.locals);
    await organizationMutation(db, owner, async (manager) => {
      const current: {
        name: string;
        description: string | null;
        cover_id: string | null;
        folder_id: string | null;
        rules: MediaSearch | null;
      }[] = await manager.query(
        'SELECT name, description, cover_id, folder_id, rules FROM albums WHERE owner_id = $1 AND id = $2 FOR UPDATE',
        [owner, id],
      );
      const item = current[0];
      if (!item) throw noAlbum();
      if ((!item.rules && changes.rules) || (item.rules && changes.coverId))
        throw smartAlbumMembership();
      const root = await requireOrganizeAlbum(manager, owner, id);
      if (
        currentFamily()?.role === 'reader' &&
        (changes.rules ||
          (changes.folderId !== undefined &&
            (await requireOrganizeFolder(manager, changes.folderId)) !== root))
      )
        requireFamilyAdministrator();
      await requireFolder(manager, owner, changes.folderId);
      await validateRules(manager, owner, changes.rules);
      if (changes.coverId) {
        const found: unknown[] = await manager.query(
          `SELECT member.media_id FROM album_media member
           JOIN media photo ON photo.owner_id = member.owner_id AND photo.id = member.media_id
           JOIN media_objects original ON original.owner_id = photo.owner_id AND original.sha256 = photo.sha256
           WHERE member.owner_id = $1 AND member.album_id = $2 AND member.media_id = $3
             AND photo.trashed_at IS NULL AND original.mime IN ('image/jpeg', 'image/png')`,
          [owner, id, changes.coverId],
        );
        if (!found.length)
          throw new HttpError(
            400,
            'INVALID_COVER',
            'La portada debe ser una fotografía disponible en el álbum.',
          );
      }
      await manager.query(
        'UPDATE albums SET name = $3, description = $4, cover_id = $5, folder_id = $6, rules = $7, updated_at = now() WHERE owner_id = $1 AND id = $2',
        [
          owner,
          id,
          changes.name ?? item.name,
          changes.description === undefined
            ? item.description
            : changes.description,
          changes.coverId === undefined ? item.cover_id : changes.coverId,
          changes.folderId === undefined ? item.folder_id : changes.folderId,
          changes.rules ?? item.rules,
        ],
      );
    });
    res.json(await readAlbum(db, owner, id));
  });

  router.post('/:id/items', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    const changes = parseInput(membership, req.body);
    const owner = libraryOwner(res.locals);
    await db.transaction(async (manager) => {
      if (changes.action === 'add') {
        await addAlbumItems(manager, owner, [id], changes.ids);
        return;
      }
      await requireOrganizeAlbum(manager, owner, id);
      const [album]: { smart: boolean }[] = await manager.query(
        'SELECT rules IS NOT NULL AS smart FROM albums WHERE owner_id = $1 AND id = $2 FOR UPDATE',
        [owner, id],
      );
      if (!album) throw noAlbum();
      if (album.smart) throw smartAlbumMembership();
      await manager.query(
        'UPDATE albums SET updated_at = now(), cover_id = CASE WHEN cover_id = ANY($3::uuid[]) THEN NULL ELSE cover_id END WHERE owner_id = $1 AND id = $2',
        [owner, id, changes.ids],
      );
      const removed: { media_id: string }[] = await manager.query(
        'WITH removed AS (DELETE FROM album_media WHERE owner_id = $1 AND album_id = $2 AND media_id = ANY($3::uuid[]) RETURNING media_id) SELECT media_id FROM removed',
        [owner, id, changes.ids],
      );
      await recordMediaActivity(
        manager,
        owner,
        removed.map(({ media_id }) => media_id),
        'referenceRemoved',
        id,
        null,
      );
    });
    res.status(204).end();
  });

  router.post('/:id/remove', async (req, res) => {
    requireFamilyAdministrator();
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    parseInput(z.strictObject({ confirm: z.literal(id) }), req.body);
    const owner = libraryOwner(res.locals);
    await organizationMutation(db, owner, async (manager) => {
      const [album]: { name: string }[] = await manager.query(
        'SELECT name FROM albums WHERE owner_id = $1 AND id = $2 FOR UPDATE',
        [owner, id],
      );
      if (!album) throw noAlbum();
      await manager.query(
        `INSERT INTO public.media_metadata_history (id, owner_id, media_id, actor_id, changes)
          SELECT gen_random_uuid(), owner_id, media_id, $3::uuid, $4::jsonb
          FROM album_media WHERE owner_id = $1 AND album_id = $2`,
        [
          owner,
          id,
          currentFamily()?.actor ?? owner,
          {
            referenceRemoved: {
              before: { id, name: album.name, kind: 'album' },
              after: null,
            },
          },
        ],
      );
      await manager.query(
        'DELETE FROM albums WHERE owner_id = $1 AND id = $2',
        [owner, id],
      );
    });
    res.status(204).end();
  });
  return router;
}

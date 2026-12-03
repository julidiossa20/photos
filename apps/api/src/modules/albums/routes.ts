import { randomUUID } from 'node:crypto';
import {
  type Album,
  albumInputSchema,
  albumUpdateSchema,
} from '@photos/shared';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput } from '../../middlewares/validation.js';
import type { AuthService } from '../auth/service.js';
import { authenticate, currentUser } from '../auth/session-middleware.js';

const noAlbum = () =>
  new HttpError(404, 'ALBUM_NOT_FOUND', 'No se encontró el álbum.');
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
const albumQuery = `
  SELECT item.id, item.name, item.description, item.cover_id AS "coverId",
    (SELECT count(*)::integer FROM album_media members
     JOIN media ON media.owner_id = members.owner_id AND media.id = members.media_id
     WHERE members.album_id = item.id AND media.trashed_at IS NULL) AS count
  FROM albums item WHERE item.owner_id = $1
`;
const originsQuery = `SELECT entry.job_id, entry.media_id,
  substring(entry.source_path FROM '(?i)^(?:Takeout/)?Google[  ](?:Fotos|Photos)/([^/]+)/') AS folder
  FROM import_entries entry
  JOIN media ON media.owner_id = entry.owner_id AND media.id = entry.media_id
  WHERE entry.owner_id = $1 AND entry.status = 'finished' AND media.trashed_at IS NULL`;
const annual = '^(Fotos del|Photos from) [0-9]{4}$';

export function albumRoutes(db: DataSource, auth: AuthService, config: Config) {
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

  router.get('/', async (req, res) => {
    parseInput(empty, req.query);
    const owner = currentUser(res.locals).id;
    res.json(
      await db.query(`${albumQuery} ORDER BY item.name, item.id LIMIT 200`, [
        owner,
      ]),
    );
  });

  router.post('/', async (req, res) => {
    parseInput(empty, req.query);
    const data = parseInput(albumInputSchema, req.body);
    const id = randomUUID();
    const owner = currentUser(res.locals).id;
    await db.query(
      'INSERT INTO albums (id, owner_id, name, description) VALUES ($1, $2, $3, $4)',
      [id, owner, data.name, data.description ?? null],
    );
    const album: Album = {
      id,
      name: data.name,
      description: data.description ?? null,
      coverId: null,
      count: 0,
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
        [currentUser(res.locals).id, annual],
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
    const owner = currentUser(res.locals).id;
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
    const albums: Album[] = await db.query(`${albumQuery} AND item.id = $2`, [
      currentUser(res.locals).id,
      id,
    ]);
    if (!albums[0]) throw noAlbum();
    res.json(albums[0]);
  });

  router.patch('/:id', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    const changes = parseInput(albumUpdateSchema, req.body);
    const owner = currentUser(res.locals).id;
    await db.transaction(async (manager) => {
      const current: {
        name: string;
        description: string | null;
        cover_id: string | null;
      }[] = await manager.query(
        'SELECT name, description, cover_id FROM albums WHERE owner_id = $1 AND id = $2 FOR UPDATE',
        [owner, id],
      );
      const item = current[0];
      if (!item) throw noAlbum();
      if (changes.coverId) {
        const found: unknown[] = await manager.query(
          'SELECT media_id FROM album_media WHERE owner_id = $1 AND album_id = $2 AND media_id = $3',
          [owner, id, changes.coverId],
        );
        if (!found.length)
          throw new HttpError(
            400,
            'INVALID_COVER',
            'La portada debe estar en el álbum.',
          );
      }
      await manager.query(
        'UPDATE albums SET name = $3, description = $4, cover_id = $5 WHERE owner_id = $1 AND id = $2',
        [
          owner,
          id,
          changes.name ?? item.name,
          changes.description === undefined
            ? item.description
            : changes.description,
          changes.coverId === undefined ? item.cover_id : changes.coverId,
        ],
      );
    });
    const rows: Album[] = await db.query(`${albumQuery} AND item.id = $2`, [
      owner,
      id,
    ]);
    if (!rows[0]) throw noAlbum();
    res.json(rows[0]);
  });

  router.post('/:id/items', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    const changes = parseInput(membership, req.body);
    const owner = currentUser(res.locals).id;
    await db.transaction(async (manager) => {
      const album: unknown[] = await manager.query(
        'SELECT id FROM albums WHERE owner_id = $1 AND id = $2 FOR UPDATE',
        [owner, id],
      );
      if (!album.length) throw noAlbum();
      if (changes.action === 'add') {
        const found: unknown[] = await manager.query(
          'SELECT id FROM media WHERE owner_id = $1 AND id = ANY($2::uuid[]) AND trashed_at IS NULL FOR KEY SHARE',
          [owner, changes.ids],
        );
        if (found.length !== changes.ids.length)
          throw new HttpError(
            404,
            'MEDIA_NOT_FOUND',
            'No se encontraron todos los archivos.',
          );
        await manager.query(
          `INSERT INTO album_media (owner_id, album_id, media_id)
          SELECT $1, $2, unnest($3::uuid[]) ON CONFLICT DO NOTHING`,
          [owner, id, changes.ids],
        );
      } else {
        await manager.query(
          'UPDATE albums SET cover_id = NULL WHERE owner_id = $1 AND id = $2 AND cover_id = ANY($3::uuid[])',
          [owner, id, changes.ids],
        );
        await manager.query(
          'DELETE FROM album_media WHERE owner_id = $1 AND album_id = $2 AND media_id = ANY($3::uuid[])',
          [owner, id, changes.ids],
        );
      }
    });
    res.status(204).end();
  });

  router.post('/:id/remove', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    parseInput(z.strictObject({ confirm: z.literal(id) }), req.body);
    const removed: { count: number }[] = await db.query(
      `
      WITH removed AS (DELETE FROM albums WHERE owner_id = $1 AND id = $2 RETURNING id)
      SELECT count(*)::integer AS count FROM removed
    `,
      [currentUser(res.locals).id, id],
    );
    if (!removed[0]?.count) throw noAlbum();
    res.status(204).end();
  });
  return router;
}

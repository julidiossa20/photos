import { randomUUID } from 'node:crypto';
import {
  type FamilyRole,
  familyAccessSchema,
  familyInvitationSchema,
  familyMemberRoleSchema,
  familyShareSchema,
  type MediaMetadata,
} from '@photos/shared';
import { Router } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput } from '../../middlewares/validation.js';
import type { AuthService } from '../auth/service.js';
import { authenticate, currentUser } from '../auth/session-middleware.js';
import { shareOriginal } from '../storage/originals.js';
import type { StorageSettings } from '../storage/volume.js';
import { lockFamily } from './scope.js';

const empty = z.strictObject({});
const key = z.strictObject({ id: z.uuid() });
const restriction = key.extend({ kind: z.enum(['photos', 'albums']) });
const unavailable = () =>
  new HttpError(404, 'FAMILY_RESOURCE_NOT_FOUND', 'No se encontró el recurso.');
const denied = () =>
  new HttpError(
    403,
    'FAMILY_ACCESS_DENIED',
    'Tu cuenta no tiene permiso para esta acción en la biblioteca familiar.',
  );
const acl = {
  photos: {
    table: 'family_photo_access',
    catalog: 'media',
    column: 'media_id',
  },
  albums: {
    table: 'family_album_access',
    catalog: 'albums',
    column: 'album_id',
  },
} as const;

async function familyOwner(db: Pick<DataSource, 'query'>) {
  const [library]: { id: string }[] = await db.query(
    'SELECT id FROM libraries WHERE personal_owner IS NULL',
  );
  if (!library) throw unavailable();
  return library.id;
}

async function adminTransaction<T>(
  db: DataSource,
  actor: string,
  update: (manager: EntityManager, owner: string) => Promise<T>,
) {
  return db.transaction(async (manager) => {
    const owner = await familyOwner(manager);
    await lockFamily(manager, owner);
    const [member] = await manager.query(
      "SELECT 1 FROM family_members WHERE library_id = $1 AND user_id = $2 AND accepted AND role = 'administrator'",
      [owner, actor],
    );
    if (!member) throw denied();
    return update(manager, owner);
  });
}

async function stopImports(
  manager: EntityManager,
  owner: string,
  member: string,
) {
  await manager.query(
    `UPDATE import_jobs SET cancel_requested = true,
        status = CASE WHEN status = 'running' THEN 'cancelled' ELSE status END,
        web_worker_pid = NULL, updated_at = now()
      WHERE owner_id = $1 AND imported_by = $2 AND status IN ('running', 'cancelled', 'failed')`,
    [owner, member],
  );
}

export function familyRoutes(
  db: DataSource,
  auth: AuthService,
  config: Config,
  storage?: StorageSettings,
) {
  const router = Router();
  const protect = csrf(config);
  router.use(secureTransport(config), authenticate(auth), (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (
      req.method !== 'GET' &&
      req.method !== 'HEAD' &&
      !req.get('authorization')
    )
      protect(req, res, next);
    else next();
  });
  router.get('/', async (req, res) => {
    parseInput(empty, req.query);
    const owner = await familyOwner(db);
    const [member]: { accepted: boolean; role: FamilyRole }[] = await db.query(
      'SELECT accepted, role FROM family_members WHERE library_id = $1 AND user_id = $2',
      [owner, currentUser(res.locals).id],
    );
    res.json({
      role: member?.accepted ? member.role : null,
      invited: member?.accepted === false,
    });
  });
  router.post('/accept', async (req, res) => {
    parseInput(empty, req.body ?? {});
    await db.transaction(async (manager) => {
      const owner = await familyOwner(manager);
      await lockFamily(manager, owner);
      const [member] = await manager.query(
        'SELECT 1 FROM family_members WHERE library_id = $1 AND user_id = $2',
        [owner, currentUser(res.locals).id],
      );
      if (!member) throw unavailable();
      await manager.query(
        'UPDATE family_members SET accepted = true WHERE library_id = $1 AND user_id = $2',
        [owner, currentUser(res.locals).id],
      );
    });
    res.status(204).end();
  });
  router.get('/members', async (req, res) => {
    parseInput(empty, req.query);
    res.json(
      await adminTransaction(
        db,
        currentUser(res.locals).id,
        async (manager, owner) =>
          manager.query(
            `SELECT account.id, account.name, account.email, member.role, member.accepted
        FROM family_members member JOIN users account ON account.id = member.user_id
        WHERE member.library_id = $1 ORDER BY account.name, account.id`,
            [owner],
          ),
      ),
    );
  });
  router.post('/members', async (req, res) => {
    const { email, role } = parseInput(familyInvitationSchema, req.body);
    await adminTransaction(
      db,
      currentUser(res.locals).id,
      async (manager, owner) => {
        const [user]: { id: string }[] = await manager.query(
          'SELECT id FROM users WHERE email = $1',
          [email],
        );
        if (!user) throw unavailable();
        const rows: unknown[] = await manager.query(
          `INSERT INTO family_members (library_id, user_id, role) VALUES ($1, $2, $3)
          ON CONFLICT DO NOTHING RETURNING user_id`,
          [owner, user.id, role],
        );
        if (!rows.length)
          throw new HttpError(
            409,
            'FAMILY_MEMBER_EXISTS',
            'La cuenta ya tiene una invitación o membresía.',
          );
      },
    );
    res.status(204).end();
  });
  router.patch('/members/:id', async (req, res) => {
    const { id } = parseInput(key, req.params);
    const { role } = parseInput(familyMemberRoleSchema, req.body);
    await adminTransaction(
      db,
      currentUser(res.locals).id,
      async (manager, owner) => {
        await preserveAdministrator(manager, owner, id, role);
        await manager.query(
          'UPDATE family_members SET role = $3 WHERE library_id = $1 AND user_id = $2',
          [owner, id, role],
        );
        if (role === 'reader') await stopImports(manager, owner, id);
      },
    );
    res.status(204).end();
  });
  router.post('/members/:id/revoke', async (req, res) => {
    const { id } = parseInput(key, req.params);
    parseInput(empty, req.body ?? {});
    await adminTransaction(
      db,
      currentUser(res.locals).id,
      async (manager, owner) => {
        await preserveAdministrator(manager, owner, id);
        await stopImports(manager, owner, id);
        await manager.query(
          'DELETE FROM family_members WHERE library_id = $1 AND user_id = $2',
          [owner, id],
        );
        for (const { table } of Object.values(acl))
          await manager.query(
            `UPDATE ${table} SET members = array_remove(members, $2)
          WHERE owner_id = $1 AND $2 = ANY(members)`,
            [owner, id],
          );
      },
    );
    res.status(204).end();
  });
  router.get('/access/:kind/:id', async (req, res) => {
    const { kind, id } = parseInput(restriction, req.params);
    const { table, column, catalog } = acl[kind];
    res.json(
      await adminTransaction(
        db,
        currentUser(res.locals).id,
        async (manager, owner) => {
          const [row]: { members: string[] | null }[] = await manager.query(
            `SELECT restriction.members FROM ${catalog} item LEFT JOIN ${table} restriction
          ON restriction.owner_id = item.owner_id AND restriction.${column} = item.id
          WHERE item.owner_id = $1 AND item.id = $2`,
            [owner, id],
          );
          if (!row) throw unavailable();
          return row;
        },
      ),
    );
  });
  router.patch('/access/:kind/:id', async (req, res) => {
    const { kind, id } = parseInput(restriction, req.params);
    const { members } = parseInput(familyAccessSchema, req.body);
    const { table, column, catalog } = acl[kind];
    await adminTransaction(
      db,
      currentUser(res.locals).id,
      async (manager, owner) => {
        const [resource] = await manager.query(
          `SELECT 1 FROM ${catalog} WHERE owner_id = $1 AND id = $2`,
          [owner, id],
        );
        if (!resource) throw unavailable();
        if (members === null) {
          await manager.query(
            `DELETE FROM ${table} WHERE owner_id = $1 AND ${column} = $2`,
            [owner, id],
          );
          return;
        }
        const valid: unknown[] = await manager.query(
          'SELECT user_id FROM family_members WHERE library_id = $1 AND user_id = ANY($2::uuid[]) AND accepted',
          [owner, members],
        );
        if (valid.length !== members.length) throw unavailable();
        await manager.query(
          `INSERT INTO ${table} (owner_id, ${column}, members) VALUES ($1, $2, $3)
        ON CONFLICT (owner_id, ${column}) DO UPDATE SET members = excluded.members`,
          [owner, id, members],
        );
      },
    );
    res.status(204).end();
  });
  router.post('/share', async (req, res) => {
    const { ids } = parseInput(familyShareSchema, req.body);
    if (!storage)
      throw new HttpError(
        503,
        'MEDIA_UNAVAILABLE',
        'No se pudo leer el almacenamiento.',
      );
    const actor = currentUser(res.locals).id;
    // Validate the entire selection against the actor's private catalogue
    // before sharing any original.
    const selected: {
      id: string;
      sha256: string;
      mime: string;
      bytes: string;
      metadata: MediaMetadata;
      sort_at: Date;
    }[] = await db.query(
      `SELECT item.id, item.sha256, item.metadata, item.sort_at,
        original.mime, original.size_bytes AS bytes
        FROM media item JOIN media_objects original USING (owner_id, sha256)
        WHERE item.owner_id = $1 AND item.id = ANY($2::uuid[])
          AND item.trashed_at IS NULL AND item.metadata->>'kind' = 'photo'
        ORDER BY item.id`,
      [actor, ids],
    );
    if (selected.length !== ids.length) throw unavailable();
    const owner = await familyOwner(db);
    for (const item of selected) {
      await db.transaction(async (manager) => {
        await lockFamily(manager, owner);
        const [permission] = await manager.query(
          "SELECT 1 FROM family_members WHERE library_id = $1 AND user_id = $2 AND accepted AND role IN ('administrator','collaborator')",
          [owner, actor],
        );
        if (!permission) throw denied();
        const [visibleSource] = await manager.query(
          'SELECT 1 FROM media WHERE owner_id = $1 AND id = $2 AND trashed_at IS NULL FOR SHARE',
          [actor, item.id],
        );
        if (!visibleSource) throw unavailable();
        if (storage.quotaBytes !== undefined) {
          const [limit]: { allowed: boolean }[] = await manager.query(
            `SELECT EXISTS (SELECT 1 FROM media_objects WHERE owner_id = $1 AND sha256 = $2)
              OR COALESCE(sum(size_bytes), 0) + $3::bigint <= $4::bigint AS allowed
              FROM media_objects WHERE owner_id = $1`,
            [owner, item.sha256, item.bytes, storage.quotaBytes],
          );
          if (!limit?.allowed)
            throw new HttpError(
              413,
              'LIBRARY_QUOTA',
              'La biblioteca alcanzó su cuota de almacenamiento.',
            );
        }
        await shareOriginal(
          storage,
          actor,
          owner,
          item.sha256,
          Number(item.bytes),
        );
        await manager.query(
          `INSERT INTO media_objects (owner_id, sha256, size_bytes, mime)
          VALUES ($1, $2, $3, $4) ON CONFLICT (owner_id, sha256) DO NOTHING`,
          [owner, item.sha256, item.bytes, item.mime],
        );
        const id = randomUUID();
        const now = new Date().toISOString();
        const metadata = {
          ...item.metadata,
          id,
          archived: false,
          importedAt: now,
          modifiedAt: now,
        };
        const [created]: { id: string }[] = await manager.query(
          `INSERT INTO media (id, owner_id, sha256, sort_at, metadata)
            VALUES ($1, $2, $3, $4, $5) ON CONFLICT (owner_id, sha256) DO NOTHING RETURNING id`,
          [id, owner, item.sha256, item.sort_at, metadata],
        );
        if (!created) return;
        await manager.query(
          `INSERT INTO media_sources (id, owner_id, media_id, source_key, metadata, private_tags, imported_by)
          VALUES ($1, $2, $3, $4, $5, '{}', $6)`,
          [randomUUID(), owner, id, `share:${id}`, metadata, actor],
        );
        await manager.query(
          'INSERT INTO processing_jobs (owner_id, media_id) VALUES ($1, $2)',
          [owner, id],
        );
      });
    }
    res.status(204).end();
  });
  return router;
}

async function preserveAdministrator(
  manager: EntityManager,
  owner: string,
  id: string,
  next?: FamilyRole,
) {
  const [member]: { role: FamilyRole; accepted: boolean }[] =
    await manager.query(
      'SELECT role, accepted FROM family_members WHERE library_id = $1 AND user_id = $2',
      [owner, id],
    );
  if (!member) throw unavailable();
  if (
    member.role !== 'administrator' ||
    !member.accepted ||
    next === 'administrator'
  )
    return;
  const [another] = await manager.query(
    "SELECT 1 FROM family_members WHERE library_id = $1 AND user_id <> $2 AND role = 'administrator' AND accepted LIMIT 1",
    [owner, id],
  );
  if (!another)
    throw new HttpError(
      409,
      'FAMILY_LAST_ADMIN',
      'Conserva al menos un administrador activo.',
    );
}

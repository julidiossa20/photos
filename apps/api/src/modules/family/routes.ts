import { randomUUID } from 'node:crypto';
import {
  accountPasswordSchema,
  type FamilyRole,
  familyAccessSchema,
  familyInvitationSchema,
  familyMemberRoleSchema,
  familyRoleSchema,
  familyShareSchema,
  type MediaMetadata,
} from '@photos/shared';
import argon2 from 'argon2';
import { Router } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput } from '../../middlewares/validation.js';
import { hashPassword } from '../auth/password.js';
import type { AuthService } from '../auth/service.js';
import { authenticate, currentUser } from '../auth/session-middleware.js';
import { sendDerivative } from '../media/delivery.js';
import { shareOriginal } from '../storage/originals.js';
import type { StorageSettings } from '../storage/volume.js';
import { lockFamily } from './scope.js';

const empty = z.strictObject({});
const key = z.strictObject({ id: z.uuid() });
const restriction = key.extend({
  kind: z.enum(['photos', 'albums', 'folders']),
});
const unavailable = () =>
  new HttpError(404, 'FAMILY_RESOURCE_NOT_FOUND', 'No se encontró el recurso.');
const denied = () =>
  new HttpError(
    403,
    'FAMILY_ACCESS_DENIED',
    'Tu cuenta no tiene permiso para esta acción en la biblioteca familiar.',
  );
const acl = {
  folders: {
    table: 'family_folder_access',
    catalog: 'album_folders',
    column: 'folder_id',
  },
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
      "SELECT 1 FROM family_members member JOIN users account ON account.id = user_id WHERE library_id = $1 AND user_id = $2 AND accepted AND member.role = 'administrator' AND account.state = 'active' AND NOT account.password_temporary",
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
    'UPDATE users SET authorization_epoch = authorization_epoch + 1 WHERE id = $1',
    [member],
  );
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
  router.get('/accounts', async (_req, res) => {
    res.json(
      await adminTransaction(
        db,
        currentUser(res.locals).id,
        async (manager, owner) => {
          const accounts = await manager.query(
            `SELECT account.id, account.name, account.email, account.state, account.last_access AS "lastAccess",
            member.role, COALESCE(member.accepted, false) AS accepted
          FROM users account LEFT JOIN family_members member ON member.library_id = $1 AND member.user_id = account.id
          ORDER BY (account.state = 'pending') DESC, account.name, account.id`,
            [owner],
          );
          const [registration] = await manager.query(
            'SELECT enabled FROM family_registration WHERE singleton',
          );
          const history = await manager.query(
            `SELECT history.id, history.action, history.created_at AS "createdAt",
           actor.name AS actor, target.name AS target
          FROM family_admin_history history
          LEFT JOIN users actor ON actor.id = history.actor_id LEFT JOIN users target ON target.id = history.target_id
          WHERE library_id = $1 ORDER BY history.id DESC LIMIT 50`,
            [owner],
          );
          return {
            accounts,
            history,
            registrationEnabled: registration.enabled,
            registrationAllowed:
              config.REGISTRATION_ENABLED ?? config.NODE_ENV !== 'production',
          };
        },
      ),
    );
  });
  router.patch('/registration', async (req, res) => {
    const { enabled } = parseInput(
      z.strictObject({ enabled: z.boolean() }),
      req.body,
    );
    const actor = currentUser(res.locals).id;
    await adminTransaction(db, actor, async (manager, owner) => {
      if (
        enabled &&
        !(config.REGISTRATION_ENABLED ?? config.NODE_ENV !== 'production')
      )
        throw new HttpError(
          403,
          'REGISTRATION_CLOSED',
          'El entorno mantiene cerrado el registro.',
        );
      await manager.query(
        'UPDATE family_registration SET enabled = $1 WHERE singleton',
        [enabled],
      );
      await audit(
        manager,
        owner,
        actor,
        null,
        enabled ? 'registration_opened' : 'registration_closed',
      );
    });
    res.sendStatus(204);
  });
  router.post('/accounts/:id', async (req, res) => {
    const { id } = parseInput(key, req.params);
    const action = parseInput(
      z.discriminatedUnion('action', [
        z.strictObject({
          action: z.literal('approve'),
          role: familyRoleSchema.default('reader'),
        }),
        z.strictObject({
          action: z.enum(['reject', 'suspend', 'reactivate', 'close_sessions']),
        }),
        z.strictObject({
          action: z.literal('reset_password'),
          password: accountPasswordSchema,
          currentPassword: z.string().min(1).max(128),
        }),
      ]),
      req.body,
    );
    const actor = currentUser(res.locals).id;
    await adminTransaction(db, actor, async (manager, owner) => {
      const [account]: { state: string; role: string }[] = await manager.query(
        'SELECT state, role FROM users WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (!account) throw unavailable();
      const next = {
        approve: 'active',
        reject: 'rejected',
        suspend: 'suspended',
        reactivate: 'active',
        close_sessions: null,
        reset_password: null,
      }[action.action];
      const expected = {
        approve: 'pending',
        reject: 'pending',
        suspend: 'active',
        reactivate: 'suspended',
        close_sessions: 'active',
        reset_password: 'active',
      }[action.action];
      if (action.action === 'reset_password') {
        if (account.role === 'ADMIN')
          throw new HttpError(
            403,
            'ADMIN_PASSWORD_MANAGED',
            'Cambia la contraseña de instalación desde el entorno.',
          );
        const [administrator] = await manager.query(
          'SELECT password_hash FROM users WHERE id = $1 FOR SHARE',
          [actor],
        );
        if (
          !(await argon2.verify(
            administrator.password_hash,
            action.currentPassword,
          ))
        )
          throw new HttpError(
            403,
            'PASSWORD_CONFIRMATION_FAILED',
            'La contraseña actual no coincide.',
          );
      }
      if (account.state !== expected)
        throw new HttpError(
          409,
          'ACCOUNT_STATE',
          'La cuenta cambió de estado. Actualiza el listado.',
        );
      if (action.action === 'suspend' || action.action === 'reset_password') {
        const [membership] = await manager.query(
          'SELECT 1 FROM family_members WHERE library_id = $1 AND user_id = $2',
          [owner, id],
        );
        if (membership) await preserveAdministrator(manager, owner, id);
      }
      if (action.action === 'approve') {
        await manager.query(
          `INSERT INTO family_members (library_id, user_id, role, accepted) VALUES ($1, $2, $3, true)
            ON CONFLICT (library_id, user_id) DO UPDATE SET role = excluded.role, accepted = true`,
          [owner, id, action.role],
        );
      }
      if (action.action === 'reset_password')
        await manager.query(
          'UPDATE users SET password_hash = $2, password_temporary = true, updated_at = now() WHERE id = $1',
          [id, await hashPassword(action.password)],
        );
      if (next)
        await manager.query('UPDATE users SET state = $2 WHERE id = $1', [
          id,
          next,
        ]);
      if (
        ['suspend', 'reject', 'close_sessions', 'reset_password'].includes(
          action.action,
        )
      ) {
        await manager.query(
          'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
          [id],
        );
        await stopImports(manager, owner, id);
        await manager.query(
          `UPDATE import_jobs SET cancel_requested = true,
          status = CASE WHEN status = 'running' THEN 'cancelled' ELSE status END, web_worker_pid = NULL
          WHERE owner_id = $1 AND status IN ('running','failed','cancelled')`,
          [id],
        );
      }
      await audit(manager, owner, actor, id, action.action);
    });
    res.sendStatus(204);
  });
  router.get('/tree', async (_req, res) => {
    res.json(
      await adminTransaction(
        db,
        currentUser(res.locals).id,
        async (manager, owner) => ({
          folders: await manager.query(
            'SELECT id, parent_id AS "parentId", name FROM album_folders WHERE owner_id = $1 ORDER BY name,id',
            [owner],
          ),
          albums: await manager.query(
            'SELECT id, folder_id AS "folderId", name, rules IS NOT NULL AS smart FROM albums WHERE owner_id = $1 ORDER BY name,id',
            [owner],
          ),
        }),
      ),
    );
  });
  router.get('/contributions', async (req, res) => {
    const { before } = parseInput(
      z.strictObject({ before: z.uuid().optional() }),
      req.query,
    );
    res.json(
      await adminTransaction(
        db,
        currentUser(res.locals).id,
        async (manager, owner) => {
          const rows = await manager.query(
            `SELECT item.id, COALESCE(item.metadata->>'title', item.metadata->>'originalName') AS title,
         item.metadata->>'kind' AS kind, account.name AS author, job.status = 'ready' AS ready
         FROM media item LEFT JOIN users account ON account.id = item.submitted_by
         JOIN processing_jobs job ON job.owner_id = item.owner_id AND job.media_id = item.id
         WHERE item.owner_id = $1 AND item.contribution_state = 'pending' AND ($2::uuid IS NULL OR item.id < $2)
         ORDER BY item.id DESC LIMIT 51`,
            [owner, before ?? null],
          );
          return {
            items: rows.slice(0, 50),
            next: rows.length > 50 ? rows[49]?.id : null,
          };
        },
      ),
    );
  });
  router.get('/contributions/:id/preview', async (req, res) => {
    const { id } = parseInput(key, req.params);
    const { video } = parseInput(
      z.strictObject({ video: z.literal('1').optional() }),
      req.query,
    );
    const owner = await adminTransaction(
      db,
      currentUser(res.locals).id,
      async (manager, owner) => {
        const [item] = await manager.query(
          "SELECT id FROM media WHERE owner_id = $1 AND id = $2 AND contribution_state = 'pending'",
          [owner, id],
        );
        if (!item) throw unavailable();
        return owner;
      },
    );
    if (!storage) throw unavailable();
    await sendDerivative(
      req,
      res,
      storage,
      owner,
      id,
      video ? 'video' : 'preview',
      unavailable,
    );
  });
  router.post('/contributions/:id', async (req, res) => {
    const { id } = parseInput(key, req.params);
    const decision = parseInput(
      z.discriminatedUnion('action', [
        z.strictObject({
          action: z.literal('approve'),
          albumId: z.uuid().optional(),
          members: z.array(z.uuid()).max(100).optional(),
        }),
        z.strictObject({ action: z.literal('reject') }),
      ]),
      req.body,
    );
    const actor = currentUser(res.locals).id;
    await adminTransaction(db, actor, async (manager, owner) => {
      const [item] = await manager.query(
        "SELECT id FROM media WHERE owner_id = $1 AND id = $2 AND contribution_state = 'pending' FOR UPDATE",
        [owner, id],
      );
      if (!item) throw unavailable();
      if (decision.action === 'approve') {
        if (decision.albumId) {
          const [album] = await manager.query(
            'SELECT id FROM albums WHERE owner_id = $1 AND id = $2 AND rules IS NULL',
            [owner, decision.albumId],
          );
          if (!album) throw unavailable();
          await manager.query(
            'INSERT INTO album_media (owner_id, album_id, media_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
            [owner, decision.albumId, id],
          );
        }
        if (decision.members) {
          await checkMembers(manager, owner, decision.members);
          await manager.query(
            `INSERT INTO family_photo_access (owner_id,media_id,members) VALUES ($1,$2,$3)
            ON CONFLICT (owner_id,media_id) DO UPDATE SET members = excluded.members`,
            [owner, id, decision.members],
          );
        }
      }
      await manager.query(
        'UPDATE media SET contribution_state = $3 WHERE owner_id = $1 AND id = $2',
        [owner, id, decision.action === 'approve' ? 'published' : 'rejected'],
      );
      await audit(
        manager,
        owner,
        actor,
        id,
        decision.action === 'approve'
          ? 'contribution_approved'
          : 'contribution_rejected',
      );
    });
    res.sendStatus(204);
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
        WHERE member.library_id = $1 AND account.state = 'active' ORDER BY account.name, account.id`,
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
          "SELECT id FROM users WHERE email = $1 AND state = 'active'",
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
        await audit(
          manager,
          owner,
          currentUser(res.locals).id,
          user.id,
          'member_invited',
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
        await stopImports(manager, owner, id);
        await audit(
          manager,
          owner,
          currentUser(res.locals).id,
          id,
          'role_changed',
        );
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
        await audit(
          manager,
          owner,
          currentUser(res.locals).id,
          id,
          'membership_revoked',
        );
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
          await audit(
            manager,
            owner,
            currentUser(res.locals).id,
            id,
            'access_changed',
          );
          return;
        }
        await checkMembers(manager, owner, members);
        await manager.query(
          `INSERT INTO ${table} (owner_id, ${column}, members) VALUES ($1, $2, $3)
        ON CONFLICT (owner_id, ${column}) DO UPDATE SET members = excluded.members`,
          [owner, id, members],
        );
        await audit(
          manager,
          owner,
          currentUser(res.locals).id,
          id,
          'access_changed',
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
          AND item.trashed_at IS NULL
        ORDER BY item.id`,
      [actor, ids],
    );
    if (selected.length !== ids.length) throw unavailable();
    const owner = await familyOwner(db);
    for (const item of selected) {
      await db.transaction(async (manager) => {
        await lockFamily(manager, owner);
        const [permission]: { role: FamilyRole }[] = await manager.query(
          "SELECT member.role FROM family_members member JOIN users account ON account.id = user_id WHERE library_id = $1 AND user_id = $2 AND accepted AND member.role IN ('administrator','collaborator') AND account.state = 'active' AND NOT account.password_temporary",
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
          `INSERT INTO media (id, owner_id, sha256, sort_at, metadata, contribution_state, submitted_by)
            VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (owner_id, sha256) DO NOTHING RETURNING id`,
          [
            id,
            owner,
            item.sha256,
            item.sort_at,
            metadata,
            permission.role === 'collaborator' ? 'pending' : 'published',
            actor,
          ],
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

async function audit(
  manager: EntityManager,
  owner: string,
  actor: string,
  target: string | null,
  action: string,
) {
  await manager.query(
    'INSERT INTO family_admin_history (library_id, actor_id, target_id, action) VALUES ($1,$2,$3,$4)',
    [owner, actor, target, action],
  );
}

async function checkMembers(
  manager: EntityManager,
  owner: string,
  members: string[],
) {
  const valid: unknown[] = await manager.query(
    `SELECT member.user_id FROM family_members member JOIN users account ON account.id = member.user_id
      WHERE library_id = $1 AND member.user_id = ANY($2::uuid[]) AND accepted AND account.state = 'active'`,
    [owner, members],
  );
  if (valid.length !== new Set(members).size) throw unavailable();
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
    "SELECT 1 FROM family_members member JOIN users account ON account.id = user_id WHERE library_id = $1 AND user_id <> $2 AND member.role = 'administrator' AND accepted AND account.state = 'active' AND NOT account.password_temporary LIMIT 1",
    [owner, id],
  );
  if (!another)
    throw new HttpError(
      409,
      'FAMILY_LAST_ADMIN',
      'Conserva al menos un administrador activo.',
    );
}

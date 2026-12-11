import {
  accountPasswordSchema,
  type FamilyRole,
  familyMemberRoleSchema,
  familyRoleSchema,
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
import type { StorageSettings } from '../storage/volume.js';
import { requireRoot, setFolderPermission } from './permissions.js';
import { lockFamily } from './scope.js';

const empty = z.strictObject({});
const key = z.strictObject({ id: z.uuid() });
const unavailable = () =>
  new HttpError(404, 'FAMILY_RESOURCE_NOT_FOUND', 'No se encontró el recurso.');
const denied = () =>
  new HttpError(
    403,
    'FAMILY_ACCESS_DENIED',
    'Tu cuenta no tiene permiso para esta acción en la biblioteca familiar.',
  );
async function familyOwner(db: Pick<DataSource, 'query'>) {
  const [library]: { id: string }[] = await db.query(
    'SELECT id FROM libraries WHERE personal_owner IS NULL',
  );
  if (!library) throw unavailable();
  return library.id;
}

async function adminTransaction<T>(
  db: DataSource,
  locals: Record<string, unknown>,
  update: (manager: EntityManager, owner: string) => Promise<T>,
) {
  return db.transaction(async (manager) => {
    const actor = currentUser(locals).id;
    const owner = await familyOwner(manager);
    await lockFamily(manager, owner);
    const [member] = await manager.query(
      "SELECT 1 FROM family_members member JOIN users account ON account.id = member.user_id JOIN sessions session ON session.user_id = account.id WHERE library_id = $1 AND member.user_id = $2 AND session.id = $3 AND session.family_admin_mode AND session.revoked_at IS NULL AND session.expires_at > now() AND accepted AND member.role = 'administrator' AND account.state = 'active' AND NOT account.password_temporary",
      [owner, actor, locals.sessionId],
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
    const [member] = await db.query(
      `SELECT membership.role, session.family_admin_mode AS admin, account.authorization_epoch::text AS epoch
        FROM family_members membership JOIN users account ON account.id = membership.user_id
        JOIN sessions session ON session.user_id = membership.user_id
        WHERE membership.library_id = $1 AND membership.user_id = $2 AND session.id = $3
          AND session.revoked_at IS NULL AND session.expires_at > now() AND account.state = 'active'
          AND NOT account.password_temporary AND membership.accepted`,
      [owner, currentUser(res.locals).id, res.locals.sessionId],
    );
    if (!member) throw denied();
    res.json({
      role: member.role,
      admin: member.role === 'administrator' && member.admin,
      epoch: member.epoch,
    });
  });

  router.patch('/mode', async (req, res) => {
    const { admin } = parseInput(
      z.strictObject({ admin: z.boolean() }),
      req.body,
    );
    const actor = currentUser(res.locals).id;
    await db.transaction(async (manager) => {
      const owner = await familyOwner(manager);
      await lockFamily(manager, owner);
      const changed = await manager.query(
        `WITH changed AS (
           UPDATE sessions session SET family_admin_mode = $4
           FROM family_members membership JOIN users account ON account.id = membership.user_id
           WHERE session.id = $1 AND session.user_id = $2 AND membership.user_id = $2
             AND membership.library_id = $3 AND membership.accepted AND membership.role = 'administrator'
             AND account.state = 'active' AND NOT account.password_temporary
             AND session.revoked_at IS NULL AND session.expires_at > now()
           RETURNING session.id
         ) SELECT id FROM changed`,
        [res.locals.sessionId, actor, owner, admin],
      );
      if (!changed.length) throw denied();
      await manager.query(
        'UPDATE users SET authorization_epoch = authorization_epoch + 1 WHERE id = $1',
        [actor],
      );
    });
    res.sendStatus(204);
  });
  router.get('/accounts', async (_req, res) => {
    res.json(
      await adminTransaction(db, res.locals, async (manager, owner) => {
        const accounts = await manager.query(
          `SELECT account.id, account.name, account.email, account.state, account.last_access AS "lastAccess",
            account.role AS "installationRole", member.role, COALESCE(member.accepted, false) AS accepted,
            (account.role = 'ADMIN' OR COALESCE(member.accepted AND member.role = 'administrator' AND NOT EXISTS (
              SELECT 1 FROM family_members other JOIN users active ON active.id = other.user_id
              WHERE other.library_id = $1 AND other.user_id <> account.id AND other.accepted
                AND other.role = 'administrator' AND active.state = 'active' AND NOT active.password_temporary
            ), false)) AS protected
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
          counts: (
            await manager.query(
              `SELECT
                (SELECT count(*)::integer FROM family_contributions WHERE owner_id = $1 AND state = 'pending') AS contributions,
                (SELECT count(*)::integer FROM family_removals WHERE owner_id = $1 AND state = 'pending') AS removals,
                (SELECT count(*)::integer FROM media item WHERE item.owner_id = $1 AND item.trashed_at IS NULL
                  AND item.contribution_state = 'published' AND (item.metadata->>'archived') IS DISTINCT FROM 'true'
                  AND NOT EXISTS (SELECT 1 FROM family_folder_media link WHERE link.owner_id = $1 AND link.media_id = item.id)
                  AND NOT EXISTS (SELECT 1 FROM album_media link JOIN albums album ON album.owner_id = link.owner_id
                    AND album.id = link.album_id WHERE link.owner_id = $1 AND link.media_id = item.id AND album.folder_id IS NOT NULL)) AS unorganized`,
              [owner],
            )
          )[0],
          registrationEnabled: registration.enabled,
          registrationAllowed:
            config.REGISTRATION_ENABLED ?? config.NODE_ENV !== 'production',
        };
      }),
    );
  });
  router.patch('/registration', async (req, res) => {
    const { enabled } = parseInput(
      z.strictObject({ enabled: z.boolean() }),
      req.body,
    );
    const actor = currentUser(res.locals).id;
    await adminTransaction(db, res.locals, async (manager, owner) => {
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
    await adminTransaction(db, res.locals, async (manager, owner) => {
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
      if (action.action === 'suspend' || action.action === 'reset_password')
        await preserveAdministrator(manager, owner, id);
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
  const level = z.enum(['view', 'organize']).nullable();
  const changes = z
    .array(z.strictObject({ id: z.uuid(), level }))
    .min(1)
    .max(500);
  router.get('/accounts/:id/access', async (req, res) => {
    const { id } = parseInput(key, req.params);
    res.json(
      await adminTransaction(db, res.locals, async (manager, owner) => {
        await manager.query(
          "SELECT set_config('photos.family_owner',$1,true), set_config('photos.family_actor',$2,true), set_config('photos.family_admin','off',true)",
          [owner, id],
        );
        const folders = await manager.query(
          `SELECT folder.id, folder.name, permission.level
        FROM album_folders folder LEFT JOIN family_root_permissions permission
          ON permission.owner_id = folder.owner_id AND permission.folder_id = folder.id AND permission.user_id = $2
        WHERE folder.owner_id = $1 AND folder.parent_id IS NULL ORDER BY lower(folder.name), folder.id`,
          [owner, id],
        );
        const photos: { id: string; name: string; visible_count: number }[] =
          await manager.query(
            `SELECT item.id, COALESCE(item.metadata->>'title',item.metadata->>'originalName','Archivo') AS name,
            count(*) OVER ()::integer AS visible_count FROM family_scope.media item
            WHERE item.owner_id = $1 AND item.contribution_state = 'published'
            ORDER BY item.sort_at DESC,item.id LIMIT 12`,
            [owner],
          );
        return {
          folders,
          visibleCount: photos[0]?.visible_count ?? 0,
          photos: photos.map(({ id, name }) => ({ id, name })),
        };
      }),
    );
  });
  router.patch('/accounts/:id/access', async (req, res) => {
    const { id } = parseInput(key, req.params);
    const data = parseInput(
      z.strictObject({ changes, confirm: z.literal(true) }),
      req.body,
    );
    await adminTransaction(db, res.locals, async (manager, owner) => {
      for (const edit of data.changes)
        await setFolderPermission(manager, owner, id, edit.id, edit.level);
      await audit(
        manager,
        owner,
        currentUser(res.locals).id,
        id,
        'access_changed',
      );
    });
    res.sendStatus(204);
  });

  router.get('/folders/:id/access', async (req, res) => {
    const { id } = parseInput(key, req.params);
    res.json(
      await adminTransaction(db, res.locals, async (manager, owner) => {
        await requireRoot(manager, owner, id);
        return manager.query(
          `SELECT account.id, account.name, account.email, permission.level
        FROM family_members membership JOIN users account ON account.id = membership.user_id
        LEFT JOIN family_root_permissions permission ON permission.owner_id = membership.library_id
          AND permission.user_id = account.id AND permission.folder_id = $2
        WHERE membership.library_id = $1 AND membership.accepted AND account.state = 'active' ORDER BY account.name, account.id`,
          [owner, id],
        );
      }),
    );
  });
  router.patch('/folders/:id/access', async (req, res) => {
    const { id } = parseInput(key, req.params);
    const data = parseInput(
      z.strictObject({ changes, confirm: z.literal(true) }),
      req.body,
    );
    await adminTransaction(db, res.locals, async (manager, owner) => {
      for (const edit of data.changes) {
        await setFolderPermission(manager, owner, edit.id, id, edit.level);
        await audit(
          manager,
          owner,
          currentUser(res.locals).id,
          edit.id,
          'access_changed',
        );
      }
    });
    res.sendStatus(204);
  });

  router.get('/my-contributions', async (req, res) => {
    const { before } = parseInput(
      z.strictObject({ before: z.uuid().optional() }),
      req.query,
    );
    const items = await db.query(
      `SELECT id, title, state, submitted_at AS "submittedAt" FROM family_contributions
        WHERE owner_id = $1 AND user_id = $2 AND ($3::uuid IS NULL OR id < $3) ORDER BY id DESC LIMIT 25`,
      [await familyOwner(db), currentUser(res.locals).id, before ?? null],
    );
    res.json({
      items: items.slice(0, 24),
      next: items.length > 24 ? items[23].id : null,
    });
  });

  router.get('/tree', async (_req, res) => {
    res.json(
      await adminTransaction(db, res.locals, async (manager, owner) => ({
        folders: await manager.query(
          'SELECT id, parent_id AS "parentId", name FROM album_folders WHERE owner_id = $1 ORDER BY name,id',
          [owner],
        ),
        albums: await manager.query(
          'SELECT id, folder_id AS "folderId", name, rules IS NOT NULL AS smart FROM albums WHERE owner_id = $1 ORDER BY name,id',
          [owner],
        ),
      })),
    );
  });
  router.get('/contributions', async (req, res) => {
    const { before } = parseInput(
      z.strictObject({ before: z.uuid().optional() }),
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
        ORDER BY intake.id DESC LIMIT 51`,
          [owner, before ?? null],
        );
        return {
          items: rows.slice(0, 50),
          next: rows.length > 50 ? rows[49].id : null,
        };
      }),
    );
  });

  router.get('/contributions/:id/preview', async (req, res) => {
    const { id } = parseInput(key, req.params);
    const { video } = parseInput(
      z.strictObject({ video: z.literal('1').optional() }),
      req.query,
    );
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
    await sendDerivative(
      req,
      res,
      storage,
      owner,
      photo,
      video ? 'video' : 'preview',
      unavailable,
    );
  });

  const ids = z
    .array(z.uuid())
    .max(100)
    .transform((values) => [...new Set(values)]);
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
        for (const id of data.folders) await requireRoot(manager, owner, id);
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

  router.get('/my-removals', async (_req, res) => {
    res.json(
      await db.query(
        `SELECT id,title,state,requested_at AS "requestedAt",decided_at AS "decidedAt",hidden
        FROM family_removals WHERE owner_id = $1 AND user_id = $2 ORDER BY requested_at DESC,id LIMIT 100`,
        [await familyOwner(db), currentUser(res.locals).id],
      ),
    );
  });

  router.get('/removals', async (_req, res) => {
    res.json(
      await adminTransaction(db, res.locals, (manager, owner) =>
        manager.query(
          `SELECT removal.id,removal.title,removal.requested_at AS "requestedAt",account.name AS requester
        FROM family_removals removal LEFT JOIN users account ON account.id = removal.user_id
        WHERE removal.owner_id = $1 AND removal.state = 'pending' ORDER BY removal.requested_at,removal.id LIMIT 100`,
          [owner],
        ),
      ),
    );
  });

  router.get('/removals/:id/references', async (req, res) => {
    const { id } = parseInput(key, req.params);
    res.json(
      await adminTransaction(db, res.locals, async (manager, owner) => {
        const [request] = await manager.query(
          "SELECT media_id FROM family_removals WHERE owner_id = $1 AND id = $2 AND state = 'pending'",
          [owner, id],
        );
        if (!request) throw unavailable();
        return removalReferences(manager, owner, request.media_id);
      }),
    );
  });

  router.post('/removals/:id', async (req, res) => {
    const { id } = parseInput(key, req.params);
    const data = parseInput(
      z.strictObject({
        action: z.enum(['reject', 'resolve', 'trash']),
        folders: ids.default([]),
        albums: ids.default([]),
        rehome: ids.default([]),
        keepHidden: z.boolean().default(false),
        confirm: z.literal(true),
      }),
      req.body,
    );
    const actor = currentUser(res.locals).id;
    await adminTransaction(db, res.locals, async (manager, owner) => {
      const [request] = await manager.query(
        "SELECT media_id FROM family_removals WHERE owner_id = $1 AND id = $2 AND state = 'pending' FOR UPDATE",
        [owner, id],
      );
      if (!request) throw unavailable();
      const photo: string = request.media_id;
      const refs = await removalReferences(manager, owner, photo);
      const folders = data.folders;
      const albums = data.albums;
      if (
        data.action === 'trash' &&
        (folders.length !== refs.folders.length ||
          albums.length !== refs.albums.length)
      )
        throw new HttpError(
          409,
          'FAMILY_REFERENCES_CHANGED',
          'Las referencias cambiaron. Abre otra vez la solicitud antes de enviarla a Papelera.',
        );
      if (data.action !== 'reject') {
        if (
          folders.some(
            (id) => !refs.folders.some((folder) => folder.id === id),
          ) ||
          albums.some((id) => !refs.albums.some((album) => album.id === id))
        )
          throw unavailable();
        await manager.query(
          'UPDATE albums SET cover_id = NULL WHERE owner_id = $1 AND cover_id = $2 AND id = ANY($3::uuid[])',
          [owner, photo, albums],
        );
        await manager.query(
          'DELETE FROM album_media WHERE owner_id = $1 AND media_id = $2 AND album_id = ANY($3::uuid[])',
          [owner, photo, albums],
        );
        await manager.query(
          'DELETE FROM family_folder_media WHERE owner_id = $1 AND media_id = $2 AND folder_id = ANY($3::uuid[])',
          [owner, photo, folders],
        );
        if (data.action === 'trash') {
          await manager.query(
            'UPDATE media SET trashed_at = COALESCE(trashed_at,now()) WHERE owner_id = $1 AND id = $2',
            [owner, photo],
          );
        } else {
          for (const folder of data.rehome)
            await requireRoot(manager, owner, folder);
          await manager.query(
            'INSERT INTO family_folder_media(owner_id,folder_id,media_id) SELECT $1,unnest($3::uuid[]),$2 ON CONFLICT DO NOTHING',
            [owner, photo, data.rehome],
          );
        }
      }
      const rejected = data.action === 'reject';
      await manager.query(
        `UPDATE family_removals SET state = $3,hidden = $4,decided_at = now(),decided_by = $5,
          removed_folders = $6,removed_albums = $7 WHERE owner_id = $1 AND id = $2`,
        [
          owner,
          id,
          rejected ? 'rejected' : 'resolved',
          !rejected && data.keepHidden,
          actor,
          rejected ? [] : folders,
          rejected ? [] : albums,
        ],
      );
      await audit(
        manager,
        owner,
        actor,
        id,
        rejected ? 'removal_rejected' : 'removal_resolved',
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
        await requireRoot(manager, owner, folder);
      await manager.query(
        `INSERT INTO family_folder_media (owner_id,folder_id,media_id)
         SELECT $1,folder,photo FROM unnest($2::uuid[]) folder CROSS JOIN unnest($3::uuid[]) photo ON CONFLICT DO NOTHING`,
        [owner, data.folders, data.photos],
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

  router.patch('/members/:id', async (req, res) => {
    const { id } = parseInput(key, req.params);
    const { role } = parseInput(familyMemberRoleSchema, req.body);
    await adminTransaction(db, res.locals, async (manager, owner) => {
      await preserveAdministrator(manager, owner, id, role);
      const [account] = await manager.query(
        "SELECT id FROM users WHERE id = $1 AND state = 'active'",
        [id],
      );
      if (!account) throw unavailable();
      await manager.query(
        `INSERT INTO family_members (library_id, user_id, role, accepted) VALUES ($1,$2,$3,true)
          ON CONFLICT (library_id,user_id) DO UPDATE SET role = excluded.role, accepted = true`,
        [owner, id, role],
      );
      await stopImports(manager, owner, id);
      if (role !== 'administrator')
        await manager.query(
          'UPDATE sessions SET family_admin_mode = false WHERE user_id = $1',
          [id],
        );
      await audit(
        manager,
        owner,
        currentUser(res.locals).id,
        id,
        'role_changed',
      );
    });
    res.status(204).end();
  });
  return router;
}

async function removalReferences(
  manager: EntityManager,
  owner: string,
  photo: string,
) {
  type Reference = { id: string; name: string; folderId: string | null };
  const folders = await manager.query<Reference[]>(
    `SELECT folder.id,folder.name,folder.parent_id AS "folderId" FROM family_folder_media link
      JOIN album_folders folder ON folder.owner_id = link.owner_id AND folder.id = link.folder_id
      WHERE link.owner_id = $1 AND link.media_id = $2 ORDER BY folder.name,folder.id`,
    [owner, photo],
  );
  const albums = await manager.query<Reference[]>(
    `SELECT album.id,album.name,album.folder_id AS "folderId" FROM album_media link
      JOIN albums album ON album.owner_id = link.owner_id AND album.id = link.album_id
      WHERE link.owner_id = $1 AND link.media_id = $2 ORDER BY album.name,album.id`,
    [owner, photo],
  );
  return { folders, albums };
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

async function preserveAdministrator(
  manager: EntityManager,
  owner: string,
  id: string,
  next?: FamilyRole,
) {
  const [member]: {
    role: FamilyRole | null;
    accepted: boolean | null;
    principal: boolean;
  }[] = await manager.query(
    `SELECT member.role, member.accepted, account.role = 'ADMIN' AS principal FROM users account
       LEFT JOIN family_members member ON member.library_id = $1 AND member.user_id = account.id WHERE account.id = $2`,
    [owner, id],
  );
  if (!member) throw unavailable();
  if (next === 'administrator') return;
  if (member.principal)
    throw new HttpError(
      409,
      'FAMILY_PRINCIPAL_ADMIN',
      'La cuenta administradora principal está protegida.',
    );
  if (member.role !== 'administrator' || !member.accepted) return;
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

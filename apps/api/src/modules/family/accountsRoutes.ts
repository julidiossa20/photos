import {
  accountPasswordSchema,
  administratorPasswordSchema,
  familyMemberRoleSchema,
  familyRoleSchema,
} from '@photos/shared';
import argon2 from 'argon2';
import type { Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { parseInput } from '../../middlewares/validation.js';
import { isFamilyAdministrator } from '../auth/account-management.js';
import { hashPassword } from '../auth/password.js';
import { currentUser } from '../auth/session-middleware.js';
import { readLimits, uploadLimits } from '../storage/upload-limits.js';
import { requireRoot, setFolderPermission } from './permissions.js';

import {
  adminTransaction,
  audit,
  key,
  preserveAdministrator,
  requireAdministratorPassword,
  stopImports,
  unavailable,
} from './routeSupport.js';
export function registerFamilyAccounts(router: Router, db: DataSource) {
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
           actor.name AS actor, target.name AS target, history.target_id AS "targetId"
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
          uploadLimits: await readLimits(manager),
        };
      }),
    );
  });
  router.patch('/upload-limits', async (req, res) => {
    const limits = parseInput(uploadLimits, req.body);
    await adminTransaction(db, res.locals, async (manager) => {
      await manager.query(
        'UPDATE family_registration SET media_mib=$1, document_mib=$2, folder_mib=$3 WHERE singleton',
        [limits.media, limits.documents, limits.folder],
      );
    });
    res.sendStatus(204);
  });
  router.patch('/registration', async (req, res) => {
    const { enabled } = parseInput(
      z.strictObject({ enabled: z.boolean() }),
      req.body,
    );
    const actor = currentUser(res.locals).id;
    await adminTransaction(db, res.locals, async (manager, owner) => {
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
        if (action.role === 'administrator' && account.role !== 'ADMIN')
          await requireAdministratorPassword(manager, id);
      }
      if (
        action.action === 'reset_password' &&
        (await isFamilyAdministrator(manager, id))
      )
        parseInput(administratorPasswordSchema, action.password);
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
    const { offset } = parseInput(
      z.strictObject({
        offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
      }),
      req.query,
    );
    res.json(
      await adminTransaction(db, res.locals, async (manager, owner) => {
        await manager.query(
          "SELECT set_config('photos.family_owner',$1,true), set_config('photos.family_actor',$2,true), set_config('photos.family_admin','off',true)",
          [owner, id],
        );
        const folders = await manager.query(
          `SELECT folder.id, folder.name, permission.level, folder.application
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
            ORDER BY item.sort_at DESC,item.id OFFSET $2 LIMIT 12`,
            [owner, offset],
          );
        return {
          folders,
          visibleCount: photos[0]?.visible_count ?? 0,
          nextOffset:
            offset + photos.length < (photos[0]?.visible_count ?? 0)
              ? offset + photos.length
              : null,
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

  router.patch('/members/:id', async (req, res) => {
    const { id } = parseInput(key, req.params);
    const { role } = parseInput(familyMemberRoleSchema, req.body);
    await adminTransaction(db, res.locals, async (manager, owner) => {
      await preserveAdministrator(manager, owner, id, role);
      const promoting =
        role === 'administrator' && !(await isFamilyAdministrator(manager, id));
      const [account] = await manager.query(
        "SELECT id, role FROM users WHERE id = $1 AND state = 'active' FOR UPDATE",
        [id],
      );
      if (!account) throw unavailable();
      await manager.query(
        `INSERT INTO family_members (library_id, user_id, role, accepted) VALUES ($1,$2,$3,true)
          ON CONFLICT (library_id,user_id) DO UPDATE SET role = excluded.role, accepted = true`,
        [owner, id, role],
      );
      if (promoting && account.role !== 'ADMIN')
        await requireAdministratorPassword(manager, id);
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
}

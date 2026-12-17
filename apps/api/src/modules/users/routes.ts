import { changePasswordSchema } from '@photos/shared';
import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { createRateLimiter } from '../../middlewares/rate-limit.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput, validateRoute } from '../../middlewares/validation.js';
import {
  changeAccountPassword,
  isFamilyAdministrator,
} from '../auth/account-management.js';
import type { AuthService } from '../auth/service.js';
import {
  authenticate,
  currentUser,
  requireRole,
} from '../auth/session-middleware.js';
import { requireOwnSession } from '../family/identity.js';
import { familyContext, requireFamilyAdministrator } from '../family/scope.js';
import { getAdminAccess } from './controller.js';

export function usersRoutes(
  db: DataSource,
  service: AuthService,
  config: Config,
) {
  const router = Router();
  const https = secureTransport(config);
  const session = authenticate(service);
  const limit = createRateLimiter({ windowMs: 15 * 60_000, limit: 15 });
  const protectWeb = csrf(config);
  const principal = requireRole('ADMIN');
  const family = familyContext(db);
  const admin: import('express').RequestHandler = (_req, _res, next) => {
    requireFamilyAdministrator();
    next();
  };

  router.get('/me', https, authenticate(service, true), async (req, res) => {
    validateRoute(req);
    res.set('Cache-Control', 'private, no-store');
    const user = currentUser(res.locals);
    const administrator =
      user.role !== 'ADMIN' &&
      (await isFamilyAdministrator(db.manager, user.id));
    res.json(
      administrator ? { ...user, administratorPasswordRequired: true } : user,
    );
  });
  router.get(
    '/admin',
    https,
    session,
    principal,
    family,
    admin,
    getAdminAccess,
  );
  router.get(
    '/admin/accounts',
    https,
    session,
    principal,
    family,
    admin,
    async (req, res) => {
      validateRoute(req);
      res.set('Cache-Control', 'private, no-store');
      res.json(
        await db.query(
          "SELECT id, name, email FROM users WHERE role = 'USER' ORDER BY name, id LIMIT 100",
        ),
      );
    },
  );
  router.post(
    '/me/password',
    https,
    limit,
    (req, res, next) => {
      if (req.get('authorization') === undefined) protectWeb(req, res, next);
      else next();
    },
    authenticate(service, true),
    async (req, res) => {
      validateRoute(req);
      await requireOwnSession(db, res.locals);
      const user = currentUser(res.locals);
      if (user.role === 'ADMIN' && !user.passwordTemporary)
        throw new HttpError(
          403,
          'ADMIN_PASSWORD_MANAGED',
          'Cambia la contraseña del administrador en el entorno y confírmala en Crear cuenta.',
        );
      const { currentPassword, newPassword } = parseInput(
        changePasswordSchema,
        req.body,
      );
      await changeAccountPassword(
        db,
        user.id,
        user.id,
        currentPassword,
        newPassword,
      );
      res.sendStatus(204);
    },
  );
  router.post(
    '/admin/accounts/:id/reset',
    https,
    limit,
    (req, res, next) => {
      if (req.get('authorization') === undefined) protectWeb(req, res, next);
      else next();
    },
    session,
    principal,
    family,
    admin,
    async (req, res) => {
      parseInput(z.strictObject({}), req.query);
      const { id } = parseInput(z.strictObject({ id: z.uuid() }), req.params);
      const actor = currentUser(res.locals).id;
      if (actor === id)
        throw new HttpError(
          400,
          'USE_OWN_PASSWORD',
          'Cambia la contraseña del administrador en el entorno y confírmala en Crear cuenta.',
        );
      const { currentPassword, newPassword } = parseInput(
        changePasswordSchema,
        req.body,
      );
      await changeAccountPassword(db, actor, id, currentPassword, newPassword);
      res.sendStatus(204);
    },
  );

  return router;
}

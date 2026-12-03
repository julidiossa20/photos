import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { createRateLimiter } from '../../middlewares/rate-limit.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput } from '../../middlewares/validation.js';
import { authController } from './controller.js';
import type { AuthService } from './service.js';
import { authenticate, currentUser } from './session-middleware.js';

export function authRoutes(service: AuthService, config: Config) {
  const root = Router();
  const credentialsLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 20,
  });
  const renewalLimit = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    limit: 60,
  });

  for (const channel of ['web', 'android'] as const) {
    const router = Router();
    const controller = authController(service, channel, config);

    router.use(secureTransport(config));
    if (channel === 'web') router.use(csrf(config));

    router.post(
      '/register',
      credentialsLimit,
      (_req, _res, next) => {
        if (!(config.REGISTRATION_ENABLED ?? config.NODE_ENV !== 'production'))
          throw new HttpError(
            403,
            'REGISTRATION_CLOSED',
            'El registro está cerrado.',
          );
        next();
      },
      controller.register,
    );
    router.post('/login', credentialsLimit, controller.login);
    router.post('/refresh', renewalLimit, controller.refresh);
    router.post('/logout', controller.logout);
    root.use(`/${channel}`, router);
  }
  root.get(
    '/sessions',
    secureTransport(config),
    authenticate(service),
    async (_req, res) => {
      res.set('Cache-Control', 'private, no-store');
      res.json(
        await service.listSessions(
          currentUser(res.locals).id,
          res.locals.sessionId,
        ),
      );
    },
  );
  root.post(
    '/sessions/:id/revoke',
    secureTransport(config),
    (req, res, next) => {
      if (req.get('authorization') === undefined) csrf(config)(req, res, next);
      else next();
    },
    authenticate(service),
    async (req, res) => {
      const { id } = parseInput(z.strictObject({ id: z.uuid() }), req.params);
      await service.revokeSession(
        currentUser(res.locals).id,
        id,
        res.locals.sessionId,
      );
      res.status(204).end();
    },
  );
  return root;
}

import { Router } from 'express';
import type { Config } from '../../config/env.js';
import { createRateLimiter } from '../../middlewares/rate-limit.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { authController } from './controller.js';
import type { AuthService } from './service.js';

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

    router.post('/register', credentialsLimit, controller.register);
    router.post('/login', credentialsLimit, controller.login);
    router.post('/refresh', renewalLimit, controller.refresh);
    router.post('/logout', controller.logout);
    root.use(`/${channel}`, router);
  }
  return root;
}

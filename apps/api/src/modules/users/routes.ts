import { Router } from 'express';
import type { Config } from '../../config/env.js';
import { secureTransport } from '../../middlewares/security.js';
import { authenticate, requireRole } from '../auth/session-middleware.js';
import type { AuthService } from '../auth/service.js';
import { getAdminAccess, getProfile } from './controller.js';

export function usersRoutes(service: AuthService, config: Config) {
  const router = Router();
  const https = secureTransport(config);
  const session = authenticate(service);

  router.get('/me', https, session, getProfile);
  router.get('/admin', https, session, requireRole('ADMIN'), getAdminAccess);

  return router;
}

import type { Request, Response } from 'express';
import { validateRoute } from '../../middlewares/validation.js';
import { currentUser } from '../auth/session-middleware.js';

export function getProfile(req: Request, res: Response) {
  validateRoute(req);
  res.json(currentUser(res.locals));
}

export function getAdminAccess(req: Request, res: Response) {
  validateRoute(req);
  res.json({ status: 'authorized' });
}

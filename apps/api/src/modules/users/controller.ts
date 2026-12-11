import type { Request, Response } from 'express';
import { validateRoute } from '../../middlewares/validation.js';

export function getAdminAccess(req: Request, res: Response) {
  validateRoute(req);
  res.json({ status: 'authorized' });
}

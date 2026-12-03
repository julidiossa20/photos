import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import { validateRoute } from '../../middlewares/validation.js';

export function healthRoutes(db: DataSource) {
  const router = Router();
  router.get('/health', (req, res) => {
    validateRoute(req);
    res.json({ status: 'ok' });
  });
  router.get('/ready', async (req, res) => {
    validateRoute(req);
    try {
      await db.query('SELECT 1 FROM sessions LIMIT 0');
    } catch {
      throw new HttpError(
        503,
        'NOT_READY',
        'Base de datos no disponible o sin migrar.',
      );
    }
    res.json({ status: 'ready' });
  });
  return router;
}

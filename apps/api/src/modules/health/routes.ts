import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import { validateRoute } from '../../middlewares/validation.js';
import { checkVolume, type StorageSettings } from '../storage/volume.js';

export function healthRoutes(db: DataSource, storage?: StorageSettings) {
  const router = Router();
  router.get('/health', (req, res) => {
    validateRoute(req);
    res.json({ status: 'ok' });
  });
  router.get('/ready', async (req, res) => {
    validateRoute(req);
    try {
      await db.query('SELECT 1 FROM sessions LIMIT 0');
      if (storage)
        await db.query('SELECT photo_hash FROM processing_jobs LIMIT 0');
    } catch {
      throw new HttpError(
        503,
        'NOT_READY',
        'Base de datos no disponible o sin migrar.',
      );
    }
    if (storage) {
      try {
        await checkVolume(storage);
      } catch {
        throw new HttpError(
          503,
          'NOT_READY',
          'Almacenamiento multimedia no disponible.',
        );
      }
    }
    res.json({ status: 'ready' });
  });
  return router;
}

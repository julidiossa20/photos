import type { Router } from 'express';
import { z } from 'zod';
import { currencyCode } from './finance.js';

import { uuid } from './schemas.js';
import type { HomeServices } from './service.js';
export function registerSettings(
  router: Router,
  { db, scope, parse, missing, error, log }: HomeServices,
) {
  router.get('/recipes/:id/image', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const [image] = await db.query(
      `SELECT image.image FROM home.recipe_images image JOIN home.recipes recipe
        ON recipe.owner_id=image.owner_id AND recipe.id=image.recipe_id
        WHERE image.owner_id=$1 AND image.recipe_id=$2 AND recipe.deleted_at IS NULL AND image.image IS NOT NULL`,
      [scope().owner, id],
    );
    if (!image) throw missing();
    res.type('image/jpeg').send(Buffer.from(image.image, 'base64'));
  });

  router.patch('/settings', async (req, res) => {
    const { currency } = parse(
      z.strictObject({
        currency: currencyCode,
      }),
      req.body,
    );
    await db.transaction(async (manager) => {
      if (scope().role !== 'administrator')
        throw error(
          403,
          'FORBIDDEN',
          'El administrador configura la moneda del hogar.',
        );
      const { owner } = scope();
      await manager.query(
        `INSERT INTO home.settings(owner_id,currency) VALUES($1,$2) ON CONFLICT(owner_id)
        DO UPDATE SET currency=excluded.currency`,
        [owner, currency],
      );
      await log(manager, 'settings', null, 'currency');
    });
    res.sendStatus(204);
  });
}

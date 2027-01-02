import { randomUUID } from 'node:crypto';
import { shoppingUnits } from '@photos/shared';
import type { Router } from 'express';
import { z } from 'zod';

import { uuid, day } from './schemas.js';
import type { HomeServices } from './service.js';
export function registerPlanning(
  router: Router,
  { db, scope, parse, invalid, requireLink, log }: HomeServices,
) {
  router.post('/meals/copy', async (req, res) => {
    const copy = parse(
      z.strictObject({ start: day, end: day, destination: day }),
      req.body,
    );
    await db.transaction(async (manager) => {
      const { owner } = scope();
      const [range] = await manager.query(
        'SELECT $2::date-$1::date AS length',
        [copy.start, copy.end],
      );
      if (range.length < 0 || range.length > 31) throw invalid();
      await manager.query(
        `INSERT INTO home.meals(id,owner_id,title,day,slot,recipe_id,servings,notes,favorite)
        SELECT gen_random_uuid(),owner_id,title,$4::date+(day-$2::date),slot,recipe_id,servings,notes,favorite
        FROM home.meals item WHERE item.owner_id=$1 AND deleted_at IS NULL AND day BETWEEN $2 AND $3
        AND NOT EXISTS (SELECT 1 FROM home.meals match WHERE match.owner_id=item.owner_id AND match.deleted_at IS NULL
          AND match.day=$4::date+(item.day-$2::date) AND (match.slot,match.title)=(item.slot,item.title))`,
        [owner, copy.start, copy.end, copy.destination],
      );
      await log(manager, 'meals', null, 'copied');
    });
    res.sendStatus(204);
  });

  router.post('/shopping_lists/:id/from-meals', async (req, res) => {
    const list = parse(uuid, req.params.id);
    const range = parse(z.strictObject({ start: day, end: day }), req.body);
    await db.transaction(async (manager) => {
      const { owner } = scope();
      await requireLink(manager, 'shopping_lists', list);
      const [period] = await manager.query(
        'SELECT $2::date-$1::date AS length',
        [range.start, range.end],
      );
      if (period.length < 0 || period.length > 31) throw invalid();
      await manager.query(
        `WITH units AS (SELECT * FROM jsonb_to_recordset($5::jsonb) AS unit(source text, unit text, factor numeric)),
      ingredients AS (
        SELECT min(value->>'name') AS name,COALESCE(normalized.unit,value->>'unit') AS unit,value->>'category' AS category,
          CASE WHEN bool_and(value->>'quantity' IS NOT NULL)
            THEN sum((value->>'quantity')::numeric*COALESCE(normalized.factor,1)*meal.servings/recipe.servings)::numeric(16,3) END AS quantity
        FROM home.meals meal JOIN home.recipes recipe ON recipe.owner_id=meal.owner_id AND recipe.id=meal.recipe_id
        CROSS JOIN LATERAL jsonb_array_elements(recipe.ingredients) value
        LEFT JOIN units normalized ON normalized.source=lower(trim(value->>'unit'))
        WHERE meal.owner_id=$1 AND meal.deleted_at IS NULL AND recipe.deleted_at IS NULL AND meal.day BETWEEN $3 AND $4
        GROUP BY lower(value->>'name'),COALESCE(normalized.unit,value->>'unit'), value->>'category'
      ), planned AS (
        SELECT *,jsonb_build_array(lower(name),unit,category)::text AS key FROM ingredients
      ), removed AS (
        UPDATE home.shopping_items item SET deleted_at=now()
        WHERE item.owner_id=$1 AND item.list_id=$2 AND item.deleted_at IS NULL AND NOT item.bought
          AND item.generation_key IS NOT NULL AND NOT EXISTS(SELECT 1 FROM planned WHERE key=item.generation_key)
      ) INSERT INTO home.shopping_items(id,owner_id,list_id,name,quantity,unit,category,bought,generation_key)
        SELECT gen_random_uuid(),$1,$2,planned.name,planned.quantity,planned.unit,planned.category,false,planned.key
        FROM planned WHERE NOT EXISTS (
          SELECT 1 FROM home.shopping_items purchased
          LEFT JOIN units normalized ON normalized.source=lower(trim(purchased.unit))
          WHERE purchased.owner_id=$1 AND purchased.list_id=$2 AND purchased.deleted_at IS NULL
            AND purchased.bought AND purchased.generation_key IS NOT NULL AND purchased.generation_key<>planned.key
            AND lower(purchased.name)=lower(planned.name)
            AND COALESCE(normalized.unit,purchased.unit)=planned.unit AND purchased.category=planned.category
        )
      ON CONFLICT(owner_id,list_id,generation_key) WHERE generation_key IS NOT NULL AND deleted_at IS NULL
      DO UPDATE SET quantity=excluded.quantity,name=excluded.name,unit=excluded.unit,category=excluded.category`,
        [owner, list, range.start, range.end, JSON.stringify(shoppingUnits)],
      );
      await log(manager, 'shopping_lists', list, 'generated');
    });
    res.sendStatus(204);
  });

  router.post('/shopping_lists/:id/copy', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const copied = randomUUID();
    await db.transaction(async (manager) => {
      const { owner } = scope();
      await requireLink(manager, 'shopping_lists', id);
      await manager.query(
        `INSERT INTO home.shopping_lists(id,owner_id,name)
        SELECT $3,owner_id,left(name,150)||' (copia)' FROM home.shopping_lists WHERE owner_id=$1 AND id=$2`,
        [owner, id, copied],
      );
      await manager.query(
        `INSERT INTO home.shopping_items(id,owner_id,list_id,name,quantity,unit,category,bought)
        SELECT gen_random_uuid(),owner_id,$3,name,quantity,unit,category,false FROM home.shopping_items
        WHERE owner_id=$1 AND list_id=$2 AND deleted_at IS NULL`,
        [owner, id, copied],
      );
      await log(manager, 'shopping_lists', copied, 'copied');
    });
    res.status(201).json({ id: copied });
  });
}

import { randomUUID } from 'node:crypto';
import { shoppingUnits } from '@photos/shared';
import type { Router } from 'express';
import type { EntityManager } from 'typeorm';
import { z } from 'zod';

import { day, quantity, title, uuid, word } from './schemas.js';
import type { HomeServices } from './service.js';

const period = z.strictObject({ start: day, end: day });
// Generated items remember the period and ingredient they came from, so a
// second generation for the same period updates them instead of duplicating.
const generationKey =
  'jsonb_build_array($3::text,$4::text,lower(trim($5::text)),$6::text,$7::text)::text';

export function registerPlanning(
  router: Router,
  { db, scope, parse, invalid, requireLink, log }: HomeServices,
) {
  async function checkPeriod(
    manager: EntityManager,
    start: string,
    end: string,
  ) {
    const [range] = await manager.query('SELECT $2::date-$1::date AS length', [
      start,
      end,
    ]);
    if (range.length < 0 || range.length > 30) throw invalid();
  }

  router.post('/meals/copy', async (req, res) => {
    const copy = parse(
      z.strictObject({
        start: day,
        end: day,
        destination: day,
        replace: z.boolean().default(false),
        preview: z.boolean().default(false),
      }),
      req.body,
    );
    const result = await db.transaction(async (manager) => {
      const { owner } = scope();
      await checkPeriod(manager, copy.start, copy.end);
      const [{ overlaps }] = await manager.query(
        'SELECT $3::date<=$2::date AND $3::date+($2::date-$1::date)>=$1::date AS overlaps',
        [copy.start, copy.end, copy.destination],
      );
      if (overlaps) throw invalid();
      const parameters = [owner, copy.start, copy.end, copy.destination];
      const duplicate = `EXISTS (SELECT 1 FROM home.meals match WHERE match.owner_id=item.owner_id AND match.deleted_at IS NULL
          AND match.day=$4::date+(item.day-$2::date) AND (match.slot,match.title)=(item.slot,item.title))`;
      const [counts] = await manager.query(
        `SELECT count(*)::int AS source,count(*) FILTER (WHERE ${duplicate})::int AS duplicates,
          (SELECT count(*)::int FROM home.meals WHERE owner_id=$1 AND deleted_at IS NULL
            AND day BETWEEN $4::date AND $4::date+($3::date-$2::date)) AS destination
        FROM home.meals item WHERE item.owner_id=$1 AND item.deleted_at IS NULL AND item.day BETWEEN $2 AND $3`,
        parameters,
      );
      if (copy.preview)
        return {
          source: counts.source,
          destination: counts.destination,
          duplicates: counts.duplicates,
        };
      const [{ replaced }] = copy.replace
        ? await manager.query(
            `WITH removed AS (UPDATE home.meals SET deleted_at=now() WHERE owner_id=$1 AND deleted_at IS NULL
              AND day BETWEEN $4::date AND $4::date+($3::date-$2::date) RETURNING id)
            SELECT count(*)::int AS replaced FROM removed`,
            parameters,
          )
        : [{ replaced: 0 }];
      const [{ copied }] = await manager.query(
        `WITH inserted AS (
          INSERT INTO home.meals(id,owner_id,title,day,slot,slot_label,recipe_id,servings,notes,favorite)
          SELECT gen_random_uuid(),owner_id,title,$4::date+(day-$2::date),slot,slot_label,recipe_id,servings,notes,favorite
          FROM home.meals item WHERE item.owner_id=$1 AND item.deleted_at IS NULL AND item.day BETWEEN $2 AND $3
            AND NOT ${duplicate}
          RETURNING id)
        SELECT count(*)::int AS copied FROM inserted`,
        parameters,
      );
      await log(manager, 'meals', null, 'copied');
      return { copied, skipped: counts.source - copied, replaced };
    });
    res.json(result);
  });

  router.post('/meals/shopping', async (req, res) => {
    const range = parse(period, req.body);
    const result = await db.transaction(async (manager) => {
      const { owner } = scope();
      await checkPeriod(manager, range.start, range.end);
      const items = await manager.query(
        `WITH units AS (SELECT * FROM jsonb_to_recordset($4::jsonb) AS unit(source text, unit text, factor numeric)),
        ingredients AS (
          SELECT min(value->>'name') AS name,COALESCE(normalized.unit,value->>'unit','') AS unit,COALESCE(value->>'category','') AS category,
            CASE WHEN bool_and(value->>'quantity' IS NOT NULL)
              THEN sum((value->>'quantity')::numeric*COALESCE(normalized.factor,1)*meal.servings/recipe.servings)::numeric(16,3) END AS quantity,
            count(DISTINCT meal.id)::int AS meals
          FROM home.meals meal JOIN home.recipes recipe ON recipe.owner_id=meal.owner_id AND recipe.id=meal.recipe_id
          CROSS JOIN LATERAL jsonb_array_elements(recipe.ingredients) value
          LEFT JOIN units normalized ON normalized.source=lower(trim(value->>'unit'))
          WHERE meal.owner_id=$1 AND meal.deleted_at IS NULL AND recipe.deleted_at IS NULL AND meal.day BETWEEN $2 AND $3
          GROUP BY lower(value->>'name'),COALESCE(normalized.unit,value->>'unit',''),COALESCE(value->>'category','')
        )
        SELECT jsonb_build_array($2::text,$3::text,lower(trim(name)),unit,category)::text AS key,
          name,trim_scale(quantity)::text AS quantity,unit,category,meals
        FROM ingredients ORDER BY lower(category),lower(name),unit`,
        [owner, range.start, range.end, JSON.stringify(shoppingUnits)],
      );
      const [{ unplanned }] = await manager.query(
        `SELECT count(*)::int AS unplanned FROM home.meals meal
        WHERE meal.owner_id=$1 AND meal.deleted_at IS NULL AND meal.day BETWEEN $2 AND $3
          AND NOT EXISTS (SELECT 1 FROM home.recipes recipe WHERE recipe.owner_id=meal.owner_id
            AND recipe.id=meal.recipe_id AND recipe.deleted_at IS NULL)`,
        [owner, range.start, range.end],
      );
      return { items, unplanned };
    });
    res.json(result);
  });

  router.post('/shopping_lists/:id/from-meals', async (req, res) => {
    const list = parse(uuid, req.params.id);
    const body = parse(
      period.extend({
        items: z
          .array(
            // Accepts the preview items as returned, ignoring their meal count.
            z.object({
              key: z.string().max(2000).optional(),
              name: title,
              quantity: quantity.nullable().default(null),
              unit: word,
              category: word,
            }),
          )
          .min(1)
          .max(300),
      }),
      req.body,
    );
    const result = await db.transaction(async (manager) => {
      const { owner } = scope();
      await requireLink(manager, 'shopping_lists', list);
      await checkPeriod(manager, body.start, body.end);
      await manager.query(
        'SELECT 1 FROM home.shopping_lists WHERE owner_id=$1 AND id=$2 FOR UPDATE',
        [owner, list],
      );
      const counts = { added: 0, updated: 0, skipped: 0 };
      for (const item of body.items) {
        const parameters = [
          owner,
          list,
          body.start,
          body.end,
          item.name,
          item.unit,
          item.category,
          item.quantity,
        ];
        const [existing] = await manager.query(
          `SELECT id,bought FROM home.shopping_items WHERE owner_id=$1 AND list_id=$2 AND deleted_at IS NULL
            AND generation_key=${generationKey} FOR UPDATE`,
          parameters.slice(0, 7),
        );
        if (existing?.bought) {
          counts.skipped += 1;
          continue;
        }
        if (existing) {
          await manager.query(
            'UPDATE home.shopping_items SET name=$3,quantity=$4::numeric,unit=$5,category=$6 WHERE owner_id=$1 AND id=$2',
            [
              owner,
              existing.id,
              item.name,
              item.quantity,
              item.unit,
              item.category,
            ],
          );
          counts.updated += 1;
          continue;
        }
        const inserted = await manager.query(
          `INSERT INTO home.shopping_items(id,owner_id,list_id,name,quantity,unit,category,bought,generation_key)
          VALUES(gen_random_uuid(),$1,$2,$5,$8::numeric,$6,$7,false,${generationKey})
          ON CONFLICT(owner_id,list_id,generation_key) WHERE generation_key IS NOT NULL AND deleted_at IS NULL
          DO NOTHING RETURNING id`,
          parameters,
        );
        if (inserted.length) counts.added += 1;
        else counts.skipped += 1;
      }
      await log(manager, 'shopping_lists', list, 'generated');
      return counts;
    });
    res.json(result);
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

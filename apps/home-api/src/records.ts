import { randomUUID } from 'node:crypto';
import type { Router } from 'express';
import { z } from 'zod';

import { screens, uuid } from './schemas.js';
import type { HomeServices } from './service.js';
export function registerRecords(
  router: Router,
  { db, scope, parse, missing, conflict, screen, save, log }: HomeServices,
) {
  router.get('/history/:group/:id', async (req, res) => {
    const group = screen(req.params.group);
    const id = parse(uuid, req.params.id);
    const { offset } = parse(
      z.strictObject({
        offset: z.coerce.number().int().min(0).max(10000000).default(0),
      }),
      req.query,
    );
    const page = await db.query(
      `SELECT event.id::text,event.operation,event.created_at AS "createdAt",
      actor.name AS actor,effective.name AS effective
      FROM home.activity event LEFT JOIN public.users actor ON actor.id=event.actor_id
      LEFT JOIN public.users effective ON effective.id=event.effective_id
      WHERE event.owner_id=$1 AND event.entity=$2 AND event.resource_id=$3 ORDER BY event.id DESC LIMIT 101 OFFSET $4`,
      [scope().owner, group, id, offset],
    );
    res.json({
      items: page.slice(0, 100),
      nextOffset: page.length > 100 ? offset + 100 : null,
    });
  });

  router.post('/:group', async (req, res) => {
    const group = screen(req.params.group);
    const id = randomUUID();
    await db.transaction((manager) =>
      save(
        manager,
        group,
        id,
        parse(screens[group] as z.ZodType<Record<string, unknown>>, req.body),
        true,
      ),
    );
    res.status(201).json({ id });
  });

  router.patch('/:group/:id', async (req, res) => {
    const group = screen(req.params.group);
    const id = parse(uuid, req.params.id);
    await db.transaction((manager) =>
      save(
        manager,
        group,
        id,
        parse(screens[group] as z.ZodType<Record<string, unknown>>, req.body),
        false,
      ),
    );
    res.sendStatus(204);
  });

  router.delete('/:group/:id', async (req, res) => {
    const group = screen(req.params.group);
    const id = parse(uuid, req.params.id);
    await db.transaction(async (manager) => {
      if (group === 'debt_payments') throw missing();
      if (group === 'accounts') {
        const [used] = await manager.query(
          `SELECT EXISTS(SELECT 1 FROM home.movements WHERE owner_id=$1 AND account_id=$2 AND deleted_at IS NULL
          UNION ALL SELECT 1 FROM home.transfers WHERE owner_id=$1 AND (source_id=$2 OR destination_id=$2) AND deleted_at IS NULL) AS used`,
          [scope().owner, id],
        );
        if (used.used)
          throw conflict(
            'La cuenta tiene movimientos o transferencias activos.',
          );
      }
      if (
        group === 'debts' &&
        (
          await manager.query(
            'SELECT 1 FROM home.debt_payments WHERE owner_id=$1 AND debt_id=$2 AND deleted_at IS NULL LIMIT 1',
            [scope().owner, id],
          )
        ).length
      )
        throw conflict('Conserva las deudas con pagos registrados.');
      if (group === 'contributions') {
        const [balance] = await manager.query(
          `SELECT COALESCE(sum(CASE WHEN other.kind='withdrawal' THEN -other.amount ELSE other.amount END),0)::text AS total
          FROM home.contributions item LEFT JOIN home.contributions other ON other.owner_id=item.owner_id AND other.goal_id=item.goal_id
            AND other.id<>item.id AND other.deleted_at IS NULL WHERE item.owner_id=$1 AND item.id=$2`,
          [scope().owner, id],
        );
        if (BigInt(balance.total) < 0n)
          throw conflict(
            'Corrige primero los retiros que dependen de esta aportación.',
          );
      }
      const extra =
        group === 'movements'
          ? 'AND bill_id IS NULL AND debt_payment_id IS NULL'
          : group === 'bills'
            ? 'AND paid IS NULL AND recurrence IS NULL'
            : '';
      const [changed] = await manager.query(
        `WITH updated AS (UPDATE home.${group} SET deleted_at=now() WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL ${extra}
          RETURNING id) SELECT id FROM updated`,
        [scope().owner, id],
      );
      if (!changed) throw missing();
      await log(manager, group, id, 'removed');
    });
    res.sendStatus(204);
  });
}

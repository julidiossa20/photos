import { randomUUID } from 'node:crypto';
import type { Router } from 'express';
import { z } from 'zod';
import { accountFor } from './finance.js';

import { uuid, day, word, link } from './schemas.js';
import type { HomeServices } from './service.js';
export function registerBills(
  router: Router,
  { db, scope, parse, missing, conflict, log, error }: HomeServices,
) {
  router.post('/bills/:id/pay', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const payment = parse(
      z.strictObject({ day, method: word, account_id: link }),
      req.body,
    );
    await db.transaction(async (manager) => {
      const { owner, actor, authenticated } = scope();
      const [bill] = await manager.query(
        'SELECT * FROM home.bills WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE',
        [owner, id],
      );
      if (!bill) throw missing();
      if (bill.paid)
        throw conflict(
          'La factura ya consta pagada. Usa Corregir pago para revertirla.',
        );
      await accountFor(
        manager,
        owner,
        payment.account_id,
        bill.currency,
        error,
      );
      await manager.query(
        `INSERT INTO home.movements(id,owner_id,kind,day,amount,category_id,description,method,notes,document_id,bill_id,actor_id,effective_id,currency,country,account_id)
          VALUES($1,$2,'expense',$3,$4,$5,$6,$7,'',$8,$9,$10,$11,$12,$13,$14)`,
        [
          randomUUID(),
          owner,
          payment.day,
          bill.amount,
          bill.category_id,
          bill.name,
          payment.method,
          bill.document_id,
          id,
          authenticated,
          actor,
          bill.currency,
          bill.country,
          payment.account_id ?? null,
        ],
      );
      await manager.query(
        'UPDATE home.bills SET paid=$3 WHERE owner_id=$1 AND id=$2',
        [owner, id, payment.day],
      );
      if (bill.recurrence)
        await manager.query(
          `INSERT INTO home.bills(id,owner_id,series_id,name,category_id,provider,amount,period,due,notes,recurrence,repeat_day,generated_from,currency,country)
        SELECT $3,owner_id,series_id,name,category_id,provider,amount,to_char(next.month,'YYYY-MM'),
          next.month::date+least(repeat_day,extract(day from next.month+interval '1 month - 1 day')::int)-1,notes,recurrence,repeat_day,id,currency,country
        FROM home.bills CROSS JOIN LATERAL
          (SELECT date_trunc('month',due)+make_interval(months=>recurrence) AS month) next
        WHERE owner_id=$1 AND id=$2 ON CONFLICT(owner_id,series_id,due)
        DO UPDATE SET deleted_at=NULL WHERE bills.generated_from=$2 AND bills.deleted_at IS NOT NULL AND bills.paid IS NULL`,
          [owner, id, randomUUID()],
        );
      await log(manager, 'bills', id, 'paid');
    });
    res.sendStatus(204);
  });

  router.post('/bills/:id/reverse', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const { keepNext } = parse(
      z.strictObject({ keepNext: z.boolean() }),
      req.body,
    );
    const result = await db.transaction(async (manager) => {
      const { owner } = scope();
      const [bill] = await manager.query(
        'SELECT paid FROM home.bills WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE',
        [owner, id],
      );
      if (!bill) throw missing();
      if (!bill.paid) return { next: 'unchanged' };
      const successors: { id: string; used: boolean }[] = await manager.query(
        `SELECT next.id,(next.paid IS NOT NULL OR EXISTS(
        SELECT 1 FROM home.activity WHERE owner_id=$1 AND entity='bills' AND resource_id=next.id AND operation NOT IN ('paid_reversed','recurrence_withdrawn')
      )) AS used FROM home.bills next WHERE next.owner_id=$1 AND next.generated_from=$2 AND next.deleted_at IS NULL FOR UPDATE`,
        [owner, id],
      );
      if (successors.some((next) => next.used) && !keepNext)
        throw conflict(
          'La siguiente factura ya fue utilizada. Confirma la reversión conservando ese vencimiento.',
        );
      const [movement] = await manager.query(
        `WITH changed AS (UPDATE home.movements SET deleted_at=now()
        WHERE owner_id=$1 AND bill_id=$2 AND deleted_at IS NULL RETURNING id) SELECT id FROM changed`,
        [owner, id],
      );
      if (!movement)
        throw conflict(
          'Falta el movimiento activo del pago. Revisa el historial antes de corregirlo.',
        );
      await log(manager, 'movements', movement.id, 'payment_voided');
      await manager.query(
        'UPDATE home.bills SET paid=NULL WHERE owner_id=$1 AND id=$2',
        [owner, id],
      );
      if (!keepNext)
        for (const next of successors) {
          await manager.query(
            'UPDATE home.bills SET deleted_at=now() WHERE owner_id=$1 AND id=$2',
            [owner, next.id],
          );
          await log(manager, 'bills', next.id, 'recurrence_withdrawn');
        }
      await log(manager, 'bills', id, 'paid_reversed');
      return {
        next: successors.length
          ? keepNext
            ? 'kept'
            : 'withdrawn'
          : 'unchanged',
      };
    });
    res.json(result);
  });
}

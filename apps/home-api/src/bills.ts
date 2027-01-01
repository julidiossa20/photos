import { randomUUID } from 'node:crypto';
import type { Router } from 'express';
import { z } from 'zod';
import { accountFor } from './finance.js';
import { expandBills, scheduleInput } from './schedules.js';

import { day, link, uuid, word } from './schemas.js';
import type { HomeServices } from './service.js';
export function registerBills(
  router: Router,
  { db, scope, parse, missing, conflict, log, error }: HomeServices,
) {
  router.post('/bills/:id/schedule', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const input = parse(scheduleInput, req.body);
    await db.transaction(async (manager) => {
      const { owner } = scope();
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1,37))',
        [owner],
      );
      const [root] = await manager.query(
        'SELECT root.id,root.schedule,root.scheduled_due::text AS first FROM home.bills root JOIN home.bills item ON item.series_id=root.id AND item.owner_id=root.owner_id WHERE root.owner_id=$1 AND item.id=$2 AND item.deleted_at IS NULL FOR UPDATE OF root',
        [owner, id],
      );
      if (!root?.schedule) throw missing();
      if (input.state === 'active' && input.type === 'fixed' && !input.estimate)
        throw conflict('Falta el importe habitual.');
      if (root.schedule.state === 'ended')
        throw conflict('La programación ha finalizado.');
      if (
        (input.state === 'active' && input.anchor < root.first) ||
        (input.state === 'active' &&
          input.anchor < new Date().toISOString().slice(0, 10))
      )
        throw conflict('Elige el primer vencimiento futuro para el cambio.');
      const next =
        input.state === 'active'
          ? {
              ...root.schedule,
              ...input,
              reference:
                input.anchor === root.schedule.anchor
                  ? root.schedule.reference
                  : Number(input.anchor.slice(-2)),
            }
          : { ...root.schedule, state: input.state };
      await manager.query(
        'UPDATE home.bills SET schedule=$3 WHERE owner_id=$1 AND id=$2',
        [owner, root.id, next],
      );
      await manager.query(
        `UPDATE home.bills SET deleted_at=now()
      WHERE owner_id=$1 AND series_id=$2 AND id<>$2 AND paid IS NULL AND received IS NULL AND issued IS NULL AND amount IS NULL AND document_id IS NULL
      AND NOT customized AND NOT cancelled AND due>current_date AND deleted_at IS NULL`,
        [owner, root.id],
      );
      if (next.state === 'active') {
        await expandBills(manager, owner, root.id);
      }
      await log(manager, 'bills', root.id, `schedule_${input.state}`);
    });
    res.sendStatus(204);
  });
  router.post('/bills/:id/cancel', async (req, res) => {
    const id = parse(uuid, req.params.id);
    parse(z.strictObject({}), req.body);
    await db.transaction(async (manager) => {
      const [result] = await manager.query(
        'WITH changed AS (UPDATE home.bills SET cancelled=true WHERE owner_id=$1 AND id=$2 AND paid IS NULL AND deleted_at IS NULL RETURNING id) SELECT id FROM changed',
        [scope().owner, id],
      );
      if (!result) throw conflict('Solo puedes cancelar una factura sin pago.');
      await log(manager, 'bills', id, 'cancelled');
    });
    res.sendStatus(204);
  });
  router.get('/bills/:id/history', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const { owner, applications } = scope();
    const [bill] = await db.query(
      'SELECT series_id FROM home.bills WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL',
      [owner, id],
    );
    if (!bill) throw missing();
    res.json(
      await db.query(
        `SELECT item.id,item.period,item.due::text AS due,item.amount::text AS amount,
        item.expected_amount::text AS expected_amount,item.received::text AS received,
        item.paid::text AS paid,item.cancelled,item.customized,item.name,item.provider,
        item.category_id,item.amount_type,item.issued::text AS issued,item.notes,
        item.recurrence,item.repeat_day,item.reminder_days,item.country,item.currency,
        CASE WHEN $3::boolean AND EXISTS (
          SELECT 1 FROM family_scope.documents doc WHERE doc.id=item.document_id
            AND doc.state='published' AND doc.trashed_at IS NULL
        ) THEN item.document_id END AS document_id,
        (SELECT jsonb_build_object(
          'id',movement.id,'day',movement.day::text,'amount',movement.amount::text,
          'method',movement.method,'account_id',movement.account_id,'account',account.name
        ) FROM home.movements movement
        LEFT JOIN home.accounts account ON account.owner_id=movement.owner_id
          AND account.id=movement.account_id
        WHERE movement.owner_id=item.owner_id AND movement.bill_id=item.id
          AND movement.deleted_at IS NULL) AS payment
        FROM home.bills item
        WHERE item.owner_id=$1 AND item.series_id=$2 AND item.deleted_at IS NULL
        ORDER BY item.due DESC,item.id`,
        [owner, bill.series_id, applications.includes('documents')],
      ),
    );
  });
  router.get('/bills/:id/expenses', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const { q } = parse(z.strictObject({ q: word }), req.query);
    res.json(
      await db.query(
        `SELECT m.id,m.description,m.day::text AS day,m.method FROM home.movements m JOIN home.bills bill ON bill.owner_id=m.owner_id AND bill.id=$2
      WHERE m.owner_id=$1 AND m.kind='expense' AND m.amount=bill.amount AND m.currency=bill.currency AND m.country=bill.country
      AND m.deleted_at IS NULL AND m.bill_id IS NULL AND m.debt_payment_id IS NULL AND bill.paid IS NULL AND NOT bill.cancelled AND bill.deleted_at IS NULL
      AND strpos(lower(m.description),lower($3))>0 ORDER BY m.day DESC,m.id LIMIT 50`,
        [scope().owner, id, q],
      ),
    );
  });
  router.post('/bills/:id/pay', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const payment = parse(
      z.strictObject({
        day,
        method: word,
        account_id: link,
        movement_id: link,
      }),
      req.body,
    );
    await db.transaction(async (manager) => {
      const { owner, actor, authenticated } = scope();
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1,37))',
        [owner],
      );
      const [bill] = await manager.query(
        'SELECT * FROM home.bills WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE',
        [owner, id],
      );
      if (!bill) throw missing();
      if (bill.cancelled || !bill.amount)
        throw conflict(
          'Indica primero el importe real de una factura vigente.',
        );
      if (bill.paid)
        throw conflict(
          'La factura ya consta pagada. Usa Corregir pago para revertirla.',
        );
      if (payment.movement_id) {
        const [matched] = await manager.query(
          `WITH linked AS (UPDATE home.movements SET bill_id=$2 WHERE owner_id=$1 AND id=$3 AND deleted_at IS NULL AND kind='expense' AND bill_id IS NULL AND debt_payment_id IS NULL AND amount=$4 AND country=$5 AND currency=$6 RETURNING day,id) SELECT day::text AS day,id FROM linked`,
          [
            owner,
            id,
            payment.movement_id,
            bill.amount,
            bill.country,
            bill.currency,
          ],
        );
        if (!matched)
          throw conflict(
            'Elige un gasto disponible del mismo importe, moneda y país.',
          );
        payment.day = matched.day;
        await log(manager, 'movements', matched.id, 'linked');
      } else {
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
      }
      await manager.query(
        'UPDATE home.bills SET paid=$3,external_payment=$4,customized=true WHERE owner_id=$1 AND id=$2',
        [owner, id, payment.day, Boolean(payment.movement_id)],
      );
      if (bill.recurrence) {
        await manager.query(
          `UPDATE home.bills SET deleted_at=NULL WHERE owner_id=$1 AND generated_from=$2 AND paid IS NULL AND NOT customized AND NOT cancelled AND deleted_at IS NOT NULL AND EXISTS (SELECT 1 FROM home.bills root WHERE root.id=$3 AND root.owner_id=$1 AND root.schedule->>'state'='active' AND (root.schedule->>'anchor')::date<=bills.due)`,
          [owner, id, bill.series_id],
        );
        await expandBills(manager, owner, bill.series_id);
      }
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
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1,37))',
        [owner],
      );
      const [bill] = await manager.query(
        'SELECT paid,external_payment FROM home.bills WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE',
        [owner, id],
      );
      if (!bill) throw missing();
      if (!bill.paid) return { next: 'unchanged' };
      const successors: { id: string; used: boolean }[] = await manager.query(
        `SELECT next.id,(next.paid IS NOT NULL OR next.customized OR next.cancelled OR EXISTS(
        SELECT 1 FROM home.activity WHERE owner_id=$1 AND entity='bills' AND resource_id=next.id AND operation NOT IN ('paid_reversed','recurrence_withdrawn')
      )) AS used FROM home.bills next WHERE next.owner_id=$1 AND next.generated_from=$2 AND next.deleted_at IS NULL FOR UPDATE`,
        [owner, id],
      );
      if (successors.some((next) => next.used) && !keepNext)
        throw conflict(
          'La siguiente factura ya fue utilizada. Confirma la reversión conservando ese vencimiento.',
        );
      const [movement] = await manager.query(
        `WITH changed AS (UPDATE home.movements SET ${bill.external_payment ? 'bill_id=NULL' : 'deleted_at=now()'}
        WHERE owner_id=$1 AND bill_id=$2 AND deleted_at IS NULL RETURNING id) SELECT id FROM changed`,
        [owner, id],
      );
      if (!movement)
        throw conflict(
          'Falta el movimiento activo del pago. Revisa el historial antes de corregirlo.',
        );
      await log(
        manager,
        'movements',
        movement.id,
        bill.external_payment ? 'unlinked' : 'payment_voided',
      );
      await manager.query(
        'UPDATE home.bills SET paid=NULL,external_payment=false WHERE owner_id=$1 AND id=$2',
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

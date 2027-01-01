import { billMonths } from '@photos/shared';
import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import { countryCode, currencyCode } from './finance.js';
import { day, uuid, word } from './schemas.js';

export const scheduleInput = z.strictObject({
  name: z.string().trim().min(1).max(160),
  provider: word,
  category_id: uuid.nullable(),
  country: countryCode,
  currency: currencyCode,
  frequency: z.literal(billMonths),
  anchor: day,
  type: z.enum(['fixed', 'variable']),
  estimate: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .nullable(),
  reminder: z.number().int().min(0).max(365).nullable(),
  notes: z.string().trim().max(8000),
  state: z.enum(['active', 'paused', 'ended']),
});

export async function expandBills(
  manager: EntityManager,
  owner: string,
  series?: string,
) {
  // Programmed dates are independent of manual due-date corrections or payments.
  await manager.query(
    `
 WITH plans AS (
 SELECT root.*, (schedule->>'anchor')::date AS anchor_date,(schedule->>'frequency')::int AS step,
 (schedule->>'reference')::int AS reference_day
 FROM home.bills root WHERE owner_id=$1 AND deleted_at IS NULL AND schedule->>'state'='active'
 AND ($2::uuid IS NULL OR root.id=$2)
 ), dates AS (
 SELECT p.*,month::date+least(reference_day,extract(day from month+interval '1 month - 1 day')::int)-1 AS planned
 FROM plans p CROSS JOIN LATERAL generate_series(date_trunc('month',anchor_date::timestamp),
 date_trunc('month',greatest(current_date,anchor_date)::timestamp)+interval '12 months',make_interval(months=>step)) month
 )
 INSERT INTO home.bills(id,owner_id,series_id,name,category_id,provider,amount,period,due,notes,recurrence,repeat_day,generated_from,currency,country,scheduled_due,expected_amount,amount_type,reminder_days)
 SELECT gen_random_uuid(),d.owner_id,d.id,d.schedule->>'name',(d.schedule->>'category_id')::uuid,
 d.schedule->>'provider',NULL,'',planned,d.schedule->>'notes',step,reference_day,
 NULL,
 d.schedule->>'currency',d.schedule->>'country',planned,(d.schedule->>'estimate')::bigint,d.schedule->>'type',(d.schedule->>'reminder')::int
 FROM dates d WHERE planned>=anchor_date AND planned>=d.scheduled_due AND NOT EXISTS (
 SELECT 1 FROM home.bills b WHERE b.owner_id=d.owner_id AND b.series_id=d.id AND (b.scheduled_due=planned OR b.due=planned) AND b.deleted_at IS NULL)
 ON CONFLICT(owner_id,series_id,due) DO UPDATE SET deleted_at=NULL,scheduled_due=excluded.scheduled_due, name=excluded.name,provider=excluded.provider,category_id=excluded.category_id,country=excluded.country,currency=excluded.currency,expected_amount=excluded.expected_amount,notes=excluded.notes,amount_type=excluded.amount_type,reminder_days=excluded.reminder_days,repeat_day=excluded.repeat_day,recurrence=excluded.recurrence
 WHERE bills.deleted_at IS NOT NULL AND bills.paid IS NULL AND NOT bills.cancelled AND NOT bills.customized AND bills.amount IS NULL AND bills.received IS NULL AND bills.document_id IS NULL AND bills.issued IS NULL AND bills.due>current_date`,
    [owner, series ?? null],
  );
  await manager.query(
    `
 WITH ordered AS (
 SELECT id,lag(id) OVER (PARTITION BY series_id ORDER BY scheduled_due,id) AS prior
 FROM home.bills WHERE owner_id=$1 AND recurrence IS NOT NULL AND deleted_at IS NULL
 AND ($2::uuid IS NULL OR series_id=$2)
 )
 UPDATE home.bills b SET generated_from=ordered.prior FROM ordered
 WHERE b.owner_id=$1 AND b.id=ordered.id AND NOT b.customized AND NOT b.cancelled AND b.generated_from IS DISTINCT FROM ordered.prior`,
    [owner, series ?? null],
  );
}

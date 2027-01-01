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

const untouched = (alias: string) =>
  `${alias}.paid IS NULL AND NOT ${alias}.cancelled AND NOT ${alias}.customized AND ${alias}.amount IS NULL
 AND ${alias}.received IS NULL AND ${alias}.document_id IS NULL AND ${alias}.issued IS NULL`;

const plannedDates = `
 WITH plans AS (
 SELECT root.*, (schedule->>'anchor')::date AS anchor_date,(schedule->>'frequency')::int AS step,
 (schedule->>'reference')::int AS reference_day
 FROM home.bills root WHERE owner_id=$1 AND deleted_at IS NULL AND schedule->>'state'='active'
 AND ($2::uuid IS NULL OR root.id=$2)
 ), dates AS (
 SELECT p.*,month::date+least(reference_day,extract(day from month+interval '1 month - 1 day')::int)-1 AS planned
 FROM plans p CROSS JOIN LATERAL generate_series(date_trunc('month',anchor_date::timestamp),
 date_trunc('month',greatest(current_date,anchor_date)::timestamp)+interval '12 months',make_interval(months=>step)) month
 )`;

export async function expandBills(
  manager: EntityManager,
  owner: string,
  series?: string,
) {
  // Programmed dates are independent of manual due-date corrections or payments.
  // scheduled_due is the stable identity of each occurrence: withdrawn, untouched
  // occurrences are restored instead of duplicated. Recurring bills can only be
  // withdrawn by schedule changes or by the former payment reversal, never by users.
  await manager.query(
    `${plannedDates}
 UPDATE home.bills b SET deleted_at=NULL,name=d.schedule->>'name',provider=d.schedule->>'provider',
 category_id=(d.schedule->>'category_id')::uuid,country=d.schedule->>'country',currency=d.schedule->>'currency',
 expected_amount=(d.schedule->>'estimate')::bigint,
 notes=d.schedule->>'notes',amount_type=d.schedule->>'type',reminder_days=(d.schedule->>'reminder')::int,
 repeat_day=d.reference_day,recurrence=d.step
 FROM dates d WHERE b.owner_id=d.owner_id AND b.series_id=d.id AND b.scheduled_due=d.planned
 AND d.planned>=d.anchor_date AND b.deleted_at IS NOT NULL AND ${untouched('b')}
 AND (b.due>current_date OR (SELECT a.operation FROM home.activity a WHERE a.owner_id=b.owner_id AND a.entity='bills'
 AND a.resource_id=b.id ORDER BY a.id DESC LIMIT 1)='recurrence_withdrawn')
 AND NOT EXISTS (SELECT 1 FROM home.bills other WHERE other.owner_id=b.owner_id AND other.series_id=b.series_id
 AND other.due=b.due AND other.deleted_at IS NULL)`,
    [owner, series ?? null],
  );
  await manager.query(
    `${plannedDates}
 INSERT INTO home.bills(id,owner_id,series_id,name,category_id,provider,amount,period,due,notes,recurrence,repeat_day,generated_from,currency,country,scheduled_due,expected_amount,amount_type,reminder_days)
 SELECT gen_random_uuid(),d.owner_id,d.id,d.schedule->>'name',(d.schedule->>'category_id')::uuid,
 d.schedule->>'provider',NULL,'',planned,d.schedule->>'notes',step,reference_day,
 NULL,
 d.schedule->>'currency',d.schedule->>'country',planned,(d.schedule->>'estimate')::bigint,d.schedule->>'type',(d.schedule->>'reminder')::int
 FROM dates d WHERE planned>=anchor_date AND planned>=d.scheduled_due AND NOT EXISTS (
 SELECT 1 FROM home.bills b WHERE b.owner_id=d.owner_id AND b.series_id=d.id
 AND (b.scheduled_due=planned OR (b.due=planned AND b.deleted_at IS NULL)))
 ON CONFLICT DO NOTHING`,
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

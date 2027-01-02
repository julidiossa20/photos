import type { MigrationInterface, QueryRunner } from 'typeorm';
export class BillSchedules1760000052000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
 ALTER TABLE home.bills
 ALTER COLUMN amount DROP NOT NULL,
 ADD COLUMN expected_amount bigint CHECK(expected_amount>0),
 ADD COLUMN amount_type text NOT NULL DEFAULT 'variable' CHECK(amount_type IN ('fixed','variable')),
 ADD COLUMN received date, ADD COLUMN reminder_days integer CHECK(reminder_days BETWEEN 0 AND 365),
 ADD COLUMN cancelled boolean NOT NULL DEFAULT false,
 ADD COLUMN customized boolean NOT NULL DEFAULT false,
 ADD COLUMN external_payment boolean NOT NULL DEFAULT false,
 ADD COLUMN scheduled_due date,
 ADD COLUMN schedule jsonb,
 ADD CONSTRAINT bill_scheduled_once UNIQUE(owner_id,series_id,scheduled_due),
 ADD CONSTRAINT bill_paid_real CHECK(paid IS NULL OR (amount IS NOT NULL AND NOT cancelled));
 UPDATE home.bills SET scheduled_due=due,received=coalesce(issued,paid),customized=true;
 WITH latest AS (
 SELECT DISTINCT ON(owner_id,series_id) * FROM home.bills WHERE deleted_at IS NULL
 ORDER BY owner_id,series_id,due DESC,id
 )
 UPDATE home.bills root SET schedule=jsonb_build_object(
 'name',last.name,'provider',last.provider,'currency',last.currency,'country',last.country,
 'category_id',last.category_id,'frequency',last.recurrence,'anchor',last.due,'reference',last.repeat_day,
 'state','active','type','variable','estimate',NULL,'notes','')
 FROM latest last WHERE root.owner_id=last.owner_id AND root.id=last.series_id AND last.recurrence IS NOT NULL;
 CREATE INDEX bills_schedule ON home.bills(owner_id) WHERE schedule IS NOT NULL;

 `);
  }
  async down() {
    throw new Error(
      'Conserva las programaciones y facturas sin importe antes de revertir.',
    );
  }
}

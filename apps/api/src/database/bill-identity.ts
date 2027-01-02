import type { MigrationInterface, QueryRunner } from 'typeorm';

// The programmed due date (bill_scheduled_once) is the stable identity of each
// occurrence. The effective due date only needs to be unique among active rows,
// so withdrawn occurrences no longer block corrections or regenerations.
export class BillIdentity1760000053000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
 ALTER TABLE home.bills DROP CONSTRAINT bills_owner_id_series_id_due_key;
 CREATE UNIQUE INDEX bills_active_due ON home.bills(owner_id,series_id,due) WHERE deleted_at IS NULL;
 CREATE INDEX IF NOT EXISTS home_activity_resource ON home.activity(owner_id,entity,resource_id,id);
 `);
  }
  async down(runner: QueryRunner) {
    await runner.query(`
 DROP INDEX IF EXISTS home.home_activity_resource;
 DROP INDEX home.bills_active_due;
 ALTER TABLE home.bills ADD CONSTRAINT bills_owner_id_series_id_due_key UNIQUE(owner_id,series_id,due);
 `);
  }
}

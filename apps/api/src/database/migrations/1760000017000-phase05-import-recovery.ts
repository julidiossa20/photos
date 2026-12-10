import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Phase05ImportRecovery1760000017000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE import_jobs
        ADD COLUMN preparation_expires_at timestamptz,
        ADD COLUMN preparation_received_at timestamptz;
      CREATE INDEX import_jobs_preparation_expiration_idx
        ON import_jobs(preparation_expires_at)
        WHERE preparation_expires_at IS NOT NULL;
    `);
  }

  async down(query: QueryRunner) {
    await query.query(`
      DROP INDEX IF EXISTS import_jobs_preparation_expiration_idx;
      ALTER TABLE import_jobs
        DROP COLUMN preparation_received_at,
        DROP COLUMN preparation_expires_at;
    `);
  }
}

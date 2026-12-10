import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Phase05ImportReport1760000018000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE import_entries
        ADD COLUMN entry_kind text NOT NULL DEFAULT 'media'
          CHECK (entry_kind IN ('media', 'auxiliary', 'incompatible', 'damaged', 'cancelled')),
        ADD COLUMN result text NOT NULL DEFAULT 'pending'
          CHECK (result IN ('pending', 'conserved', 'verified', 'auxiliary', 'incompatible', 'damaged',
                           'cancelled', 'failed', 'metadata_conflict'));
      UPDATE import_entries
        SET result = CASE status
          WHEN 'finished' THEN 'conserved'
          WHEN 'failed' THEN 'failed'
          ELSE 'pending'
        END;
    `);
  }

  async down(query: QueryRunner) {
    await query.query(`
      ALTER TABLE import_entries DROP COLUMN result, DROP COLUMN entry_kind;
    `);
  }
}

import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Operations1760000007000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE account_audit (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        action text NOT NULL CHECK (action IN ('password_reset', 'session_revoked')),
        occurred_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE processing_jobs ADD COLUMN photo_hash bit(64);
    `);
  }

  async down(query: QueryRunner) {
    await query.query(
      'ALTER TABLE processing_jobs DROP COLUMN photo_hash; DROP TABLE account_audit',
    );
  }
}

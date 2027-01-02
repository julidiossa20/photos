import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FamilyAdmin1760000009000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE account_bootstrap (
        singleton boolean PRIMARY KEY CHECK (singleton),
        user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE account_audit ADD COLUMN actor_id uuid REFERENCES users(id) ON DELETE SET NULL;
    `);
  }

  async down(query: QueryRunner) {
    await query.query(
      'ALTER TABLE account_audit DROP COLUMN actor_id; DROP TABLE account_bootstrap',
    );
  }
}

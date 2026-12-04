import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SingleAdmin1760000010000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(
      "CREATE UNIQUE INDEX users_single_admin_idx ON users (role) WHERE role = 'ADMIN'",
    );
  }

  async down(query: QueryRunner) {
    await query.query('DROP INDEX users_single_admin_idx');
  }
}

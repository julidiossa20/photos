import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CloseFamilyRegistration1760000046000
  implements MigrationInterface
{
  async up(query: QueryRunner) {
    await query.query(`
    ALTER TABLE family_registration ALTER COLUMN enabled SET DEFAULT false;
    UPDATE family_registration SET enabled = false
     WHERE singleton AND enabled AND NOT EXISTS (
       SELECT 1 FROM family_admin_history WHERE action = 'registration_opened'
     );
  `);
  }
  async down(query: QueryRunner) {
    // Rolling back a schema must never open the current registration.
    await query.query(
      'ALTER TABLE family_registration ALTER COLUMN enabled SET DEFAULT true',
    );
  }
}

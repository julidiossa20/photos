import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AdminAudit1760000008000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE account_audit DROP CONSTRAINT account_audit_action_check,
        ADD CONSTRAINT account_audit_action_check
        CHECK (action IN ('password_reset', 'session_revoked', 'admin_granted'))
    `);
  }

  async down(query: QueryRunner) {
    await query.query(`
      ALTER TABLE account_audit DROP CONSTRAINT account_audit_action_check,
        ADD CONSTRAINT account_audit_action_check
        CHECK (action IN ('password_reset', 'session_revoked'))
    `);
  }
}

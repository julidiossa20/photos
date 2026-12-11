import type { MigrationInterface, QueryRunner } from 'typeorm';

export class LoginThrottle1760000027000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE login_attempts (
        identity char(64) PRIMARY KEY,
        failures smallint NOT NULL DEFAULT 0,
        allowed_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        lease_token uuid,
        lease_until timestamptz
      );
      CREATE INDEX login_attempts_expiration ON login_attempts(expires_at);
      CREATE TABLE login_attempt_budget (
        singleton boolean PRIMARY KEY CHECK (singleton),
        window_start timestamptz NOT NULL,
        attempts integer NOT NULL
      );
      INSERT INTO login_attempt_budget VALUES (true, now(), 0);
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT, INSERT, UPDATE, DELETE ON login_attempts TO photos_app;
          GRANT SELECT, UPDATE ON login_attempt_budget TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down(query: QueryRunner) {
    await query.query('DROP TABLE login_attempts, login_attempt_budget');
  }
}

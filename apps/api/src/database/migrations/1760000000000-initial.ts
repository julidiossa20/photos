import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Initial1760000000000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE users (
        id uuid PRIMARY KEY, email varchar(254) NOT NULL UNIQUE,
        name varchar(80) NOT NULL, password_hash text NOT NULL,
        role varchar(5) NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'ADMIN')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE sessions (
        id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        channel varchar(7) NOT NULL CHECK (channel IN ('web', 'android')),
        created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
        revoked_at timestamptz
      );
      CREATE INDEX sessions_user_idx ON sessions(user_id);
      CREATE INDEX sessions_expiry_idx ON sessions(expires_at);
      CREATE TABLE refresh_tokens (
        hash char(64) PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(), consumed_at timestamptz
      );
      CREATE INDEX refresh_tokens_session_idx ON refresh_tokens(session_id);
    `);
  }
  async down(query: QueryRunner) {
    await query.query(
      'DROP TABLE refresh_tokens; DROP TABLE sessions; DROP TABLE users',
    );
  }
}

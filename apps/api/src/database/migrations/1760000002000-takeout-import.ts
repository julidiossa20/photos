import type { MigrationInterface, QueryRunner } from 'typeorm';

export class TakeoutImport1760000002000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE import_jobs (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        fingerprint char(64) NOT NULL,
        status text NOT NULL CHECK (status IN ('running', 'cancelled', 'finished', 'failed')),
        summary jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (owner_id, id)
      );
      CREATE INDEX import_jobs_owner_idx ON import_jobs(owner_id, updated_at DESC);
      CREATE TABLE import_entries (
        owner_id uuid NOT NULL,
        job_id uuid NOT NULL,
        part integer NOT NULL CHECK (part >= 0),
        source_path text NOT NULL,
        sidecar_key text,
        media_id uuid,
        status text NOT NULL CHECK (status IN ('pending', 'finished', 'failed')),
        PRIMARY KEY (job_id, part, source_path),
        FOREIGN KEY (owner_id, job_id) REFERENCES import_jobs(owner_id, id) ON DELETE CASCADE,
        FOREIGN KEY (owner_id, media_id) REFERENCES media(owner_id, id) ON DELETE CASCADE
      );
    `);
  }

  async down(query: QueryRunner) {
    await query.query('DROP TABLE import_entries; DROP TABLE import_jobs');
  }
}

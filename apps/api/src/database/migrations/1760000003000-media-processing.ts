import type { MigrationInterface, QueryRunner } from 'typeorm';

export class MediaProcessing1760000003000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE processing_jobs (
        media_id uuid PRIMARY KEY,
        owner_id uuid NOT NULL,
        status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'ready', 'failed')),
        attempts integer NOT NULL DEFAULT 0,
        available_at timestamptz NOT NULL DEFAULT now(),
        lease_until timestamptz,
        lease_token uuid,
        FOREIGN KEY (owner_id, media_id) REFERENCES media(owner_id, id) ON DELETE CASCADE
      );
      CREATE INDEX processing_jobs_pending_idx ON processing_jobs(available_at, media_id) WHERE status IN ('pending', 'running');
      INSERT INTO processing_jobs (media_id, owner_id) SELECT id, owner_id FROM media;
    `);
  }

  async down(query: QueryRunner) {
    await query.query('DROP TABLE processing_jobs');
  }
}

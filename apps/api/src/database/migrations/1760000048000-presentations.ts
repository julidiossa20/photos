import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Presentations1760000048000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
 CREATE TABLE presentations (
 owner_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 config jsonb NOT NULL,
 PRIMARY KEY(owner_id,id)
 );
 CREATE UNIQUE INDEX presentations_normal ON presentations(owner_id) WHERE config->>'normal'='true';
 ALTER TABLE processing_jobs ADD COLUMN focus_score real, ADD COLUMN exposure_score real, ADD COLUMN analysis_after timestamptz NOT NULL DEFAULT now();
 CREATE INDEX processing_quality_queue ON processing_jobs(analysis_after,media_id) WHERE status='ready' AND photo_hash IS NOT NULL AND focus_score IS NULL;
 CREATE TABLE suggestion_reviews (
 owner_id uuid NOT NULL,media_id uuid NOT NULL, partner uuid NOT NULL,
 PRIMARY KEY(owner_id,media_id,partner),
 FOREIGN KEY(owner_id,media_id) REFERENCES media(owner_id,id) ON DELETE CASCADE,
 FOREIGN KEY(owner_id,partner) REFERENCES media(owner_id,id) ON DELETE CASCADE
 );
 DO $$ BEGIN IF EXISTS(SELECT FROM pg_roles WHERE rolname='photos_app') THEN
 GRANT SELECT,INSERT,UPDATE,DELETE ON presentations TO photos_app;
 GRANT SELECT,INSERT ON suggestion_reviews TO photos_app;
 END IF; END $$;`);
  }
  async down(runner: QueryRunner) {
    await runner.query(
      'DROP TABLE suggestion_reviews,presentations; ALTER TABLE processing_jobs DROP COLUMN focus_score,DROP COLUMN exposure_score,DROP COLUMN analysis_after',
    );
  }
}

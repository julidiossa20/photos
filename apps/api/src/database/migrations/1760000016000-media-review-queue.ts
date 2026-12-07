import type { MigrationInterface, QueryRunner } from 'typeorm';

export class MediaReviewQueue1760000016000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE media
        ADD COLUMN review_state text NOT NULL DEFAULT 'pending' CHECK (review_state IN ('pending', 'reviewed', 'deferred')),
        ADD COLUMN review_revision integer NOT NULL DEFAULT 0 CHECK (review_revision >= 0),
        ADD COLUMN reviewed_at timestamptz,
        ADD CONSTRAINT media_review_date_check CHECK ((review_state = 'reviewed') = (reviewed_at IS NOT NULL));
      CREATE TABLE media_review_resume (
        owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        media_id uuid NOT NULL,
        imported_key text NOT NULL
      );
      CREATE INDEX media_pending_review_idx ON media(
        owner_id, (COALESCE(metadata->>'importedAt', '') COLLATE "C") DESC, id DESC
      ) WHERE review_state = 'pending' AND trashed_at IS NULL
        AND (metadata->>'archived') IS DISTINCT FROM 'true';
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT, INSERT, UPDATE ON media_review_resume TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down(query: QueryRunner) {
    await query.query(`
      DROP INDEX media_pending_review_idx;
      DROP TABLE media_review_resume;
      ALTER TABLE media DROP CONSTRAINT media_review_date_check,
        DROP COLUMN reviewed_at, DROP COLUMN review_revision, DROP COLUMN review_state;
    `);
  }
}

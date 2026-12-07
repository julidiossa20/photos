import type { MigrationInterface, QueryRunner } from 'typeorm';

export class MetadataReview1760000015000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE media_tags ADD COLUMN revision integer NOT NULL DEFAULT 0;
      ALTER TABLE media_metadata_batches ADD COLUMN expires_at timestamptz
        NOT NULL DEFAULT (now() + interval '7 days');
      CREATE INDEX media_metadata_batches_expiration_idx
        ON media_metadata_batches(owner_id, expires_at, id);
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT DELETE ON media_metadata_batches TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down(query: QueryRunner) {
    await query.query(`
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          REVOKE DELETE ON media_metadata_batches FROM photos_app;
        END IF;
      END $$;
      DROP INDEX media_metadata_batches_expiration_idx;
      ALTER TABLE media_metadata_batches DROP COLUMN expires_at;
      ALTER TABLE media_tags DROP COLUMN revision;
    `);
  }
}

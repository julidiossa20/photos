import type { MigrationInterface, QueryRunner } from 'typeorm';

export class MediaOrganization1760000014000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE media ADD COLUMN metadata_revision integer NOT NULL DEFAULT 0;
      CREATE TABLE media_tags (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name varchar(80) NOT NULL,
        normalized_name text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (owner_id, id),
        UNIQUE (owner_id, normalized_name)
      );
      CREATE TABLE media_tag_memberships (
        owner_id uuid NOT NULL,
        media_id uuid NOT NULL,
        tag_id uuid NOT NULL,
        PRIMARY KEY (owner_id, media_id, tag_id),
        FOREIGN KEY (owner_id, media_id) REFERENCES media(owner_id, id) ON DELETE CASCADE,
        FOREIGN KEY (owner_id, tag_id) REFERENCES media_tags(owner_id, id) ON DELETE CASCADE
      );
      CREATE INDEX media_tag_lookup_idx ON media_tag_memberships(owner_id, tag_id, media_id);
      CREATE TABLE media_metadata_history (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL,
        media_id uuid NOT NULL,
        actor_id uuid NOT NULL,
        operation_id uuid,
        changes jsonb NOT NULL,
        changed_at timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY (owner_id, media_id) REFERENCES media(owner_id, id) ON DELETE CASCADE
      );
      CREATE INDEX media_metadata_history_idx ON media_metadata_history(owner_id, media_id, changed_at DESC, id DESC);
      CREATE TABLE media_metadata_batches (
        owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        id uuid NOT NULL,
        fingerprint text NOT NULL,
        result jsonb NOT NULL,
        PRIMARY KEY (owner_id, id)
      );
      CREATE FUNCTION photos_capture_key(document jsonb) RETURNS text
        LANGUAGE sql IMMUTABLE PARALLEL SAFE
        RETURN rtrim(COALESCE(document->'partialCapture'->>'value',
          document->'capturedAt'->>'localTime', document->'capturedAt'->>'instant', ''), 'Z');
      CREATE INDEX media_capture_precision_idx ON media(
        owner_id, (left(photos_capture_key(metadata), 7) COLLATE "C") DESC,
        (photos_capture_key(metadata) COLLATE "C") DESC,
        (CASE WHEN metadata ? 'partialCapture' THEN '-infinity'::timestamptz ELSE sort_at END) DESC,
        id DESC
      ) WHERE trashed_at IS NULL AND (metadata->>'archived') IS DISTINCT FROM 'true';
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT, INSERT, UPDATE, DELETE ON media_tags TO photos_app;
          GRANT SELECT, INSERT, DELETE ON media_tag_memberships TO photos_app;
          GRANT SELECT, INSERT ON media_metadata_history, media_metadata_batches TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down(query: QueryRunner) {
    await query.query(`
      DROP INDEX media_capture_precision_idx;
      DROP FUNCTION photos_capture_key(jsonb);
      DROP TABLE media_metadata_batches, media_metadata_history, media_tag_memberships, media_tags;
      ALTER TABLE media DROP COLUMN metadata_revision;
    `);
  }
}

import type { MigrationInterface, QueryRunner } from 'typeorm';

export class MediaCatalog1760000001000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE media_objects (
        owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        sha256 char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
        size_bytes bigint NOT NULL CHECK (size_bytes > 0),
        mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'video/mp4')),
        PRIMARY KEY (owner_id, sha256)
      );
      CREATE TABLE media (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL,
        sha256 char(64) NOT NULL,
        sort_at timestamptz NOT NULL,
        metadata jsonb NOT NULL,
        snapshot_pending boolean NOT NULL DEFAULT true,
        UNIQUE (owner_id, sha256),
        UNIQUE (owner_id, id),
        FOREIGN KEY (owner_id, sha256) REFERENCES media_objects(owner_id, sha256) ON DELETE CASCADE
      );
      CREATE INDEX media_owner_sort_idx ON media(owner_id, sort_at DESC, id DESC);
      CREATE INDEX media_pending_snapshot_idx ON media(id) WHERE snapshot_pending;
      CREATE TABLE media_sources (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL,
        media_id uuid NOT NULL,
        source_key text NOT NULL,
        metadata jsonb NOT NULL,
        private_tags jsonb NOT NULL,
        UNIQUE (owner_id, source_key),
        FOREIGN KEY (owner_id, media_id) REFERENCES media(owner_id, id) ON DELETE CASCADE
      );
      CREATE INDEX media_sources_media_idx ON media_sources(owner_id, media_id);
    `);
  }

  async down(query: QueryRunner) {
    await query.query(
      'DROP TABLE media_sources; DROP TABLE media; DROP TABLE media_objects',
    );
  }
}

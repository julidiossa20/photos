import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AlbumFolders1760000013000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE album_folders (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        parent_id uuid,
        name varchar(120) NOT NULL,
        description text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (owner_id, id),
        CHECK (id <> parent_id),
        FOREIGN KEY (owner_id, parent_id) REFERENCES album_folders(owner_id, id)
      );
      CREATE UNIQUE INDEX album_folders_name_idx
        ON album_folders(owner_id, parent_id, lower(name)) NULLS NOT DISTINCT;
      ALTER TABLE albums ADD COLUMN folder_id uuid,
        ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
        ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
        ADD FOREIGN KEY (owner_id, folder_id) REFERENCES album_folders(owner_id, id);
      CREATE INDEX albums_location_idx ON albums(owner_id, folder_id, name, id);
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT, INSERT, UPDATE, DELETE ON album_folders TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down(query: QueryRunner) {
    await query.query(`
      DROP INDEX albums_location_idx;
      ALTER TABLE albums DROP COLUMN folder_id, DROP COLUMN created_at, DROP COLUMN updated_at;
      DROP TABLE album_folders;
    `);
  }
}

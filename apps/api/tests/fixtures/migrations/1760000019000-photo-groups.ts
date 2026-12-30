import type { MigrationInterface, QueryRunner } from 'typeorm';

export class PhotoGroups1760000019000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE photo_groups (
        owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        id uuid NOT NULL,
        kind text NOT NULL CHECK (kind IN ('similar', 'burst', 'versions')),
        representative_id uuid,
        PRIMARY KEY (owner_id, id),
        FOREIGN KEY (owner_id, representative_id) REFERENCES media(owner_id, id)
          ON DELETE SET NULL (representative_id)
      );
      CREATE TABLE photo_group_members (
        owner_id uuid NOT NULL,
        group_id uuid NOT NULL,
        media_id uuid NOT NULL,
        PRIMARY KEY (owner_id, media_id),
        FOREIGN KEY (owner_id, group_id) REFERENCES photo_groups(owner_id, id) ON DELETE CASCADE,
        FOREIGN KEY (owner_id, media_id) REFERENCES media(owner_id, id) ON DELETE CASCADE
      );
      CREATE INDEX photo_group_members_group_idx ON photo_group_members(owner_id, group_id);
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT, INSERT, UPDATE, DELETE ON photo_groups TO photos_app;
          GRANT SELECT, INSERT ON photo_group_members TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down(query: QueryRunner) {
    await query.query(
      'DROP TABLE photo_group_members; DROP TABLE photo_groups',
    );
  }
}

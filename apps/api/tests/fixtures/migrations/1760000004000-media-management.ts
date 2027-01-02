import type { MigrationInterface, QueryRunner } from 'typeorm';

export class MediaManagement1760000004000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE media ADD COLUMN favorite boolean NOT NULL DEFAULT false,
        ADD COLUMN trashed_at timestamptz;
      CREATE INDEX media_favorites_idx ON media(owner_id, sort_at DESC, id DESC) WHERE favorite AND trashed_at IS NULL;
      CREATE INDEX media_trash_idx ON media(owner_id, sort_at DESC, id DESC) WHERE trashed_at IS NOT NULL;
    `);
  }
  async down(query: QueryRunner) {
    await query.query(
      'ALTER TABLE media DROP COLUMN favorite, DROP COLUMN trashed_at',
    );
  }
}

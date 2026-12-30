import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Albums1760000005000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE albums (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name varchar(120) NOT NULL,
        description text,
        cover_id uuid,
        UNIQUE (owner_id, id),
        FOREIGN KEY (owner_id, cover_id) REFERENCES media(owner_id, id) ON DELETE SET NULL (cover_id)
      );
      CREATE INDEX albums_owner_idx ON albums(owner_id, name, id);
      CREATE TABLE album_media (
        owner_id uuid NOT NULL,
        album_id uuid NOT NULL,
        media_id uuid NOT NULL,
        PRIMARY KEY (album_id, media_id),
        FOREIGN KEY (owner_id, album_id) REFERENCES albums(owner_id, id) ON DELETE CASCADE,
        FOREIGN KEY (owner_id, media_id) REFERENCES media(owner_id, id) ON DELETE CASCADE
      );
      CREATE INDEX album_media_item_idx ON album_media(owner_id, media_id);
    `);
  }
  async down(query: QueryRunner) {
    await query.query('DROP TABLE album_media; DROP TABLE albums');
  }
}

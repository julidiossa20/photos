import type { MigrationInterface, QueryRunner } from 'typeorm';

export class MediaSearch1760000006000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE INDEX media_search_idx ON media USING gin (to_tsvector('simple',
        coalesce(metadata->>'originalName', '') || ' ' ||
        coalesce(metadata->>'title', '') || ' ' ||
        coalesce(metadata->'description'->>'text', '')
      ));
    `);
  }
  async down(query: QueryRunner) {
    await query.query('DROP INDEX media_search_idx');
  }
}

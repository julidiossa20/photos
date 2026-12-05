import type { MigrationInterface, QueryRunner } from 'typeorm';

export class MediaTimeline1760000012000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE INDEX media_owner_timeline_idx ON media (
        owner_id,
        (COALESCE(left(COALESCE(metadata->'capturedAt'->>'localTime',
          metadata->'capturedAt'->>'instant'), 7), '')) DESC,
        (rtrim(COALESCE(metadata->'capturedAt'->>'localTime',
          metadata->'capturedAt'->>'instant', ''), 'Z')) DESC,
        sort_at DESC,
        id DESC
      ) WHERE trashed_at IS NULL AND (metadata->>'archived') IS DISTINCT FROM 'true'
    `);
  }

  async down(query: QueryRunner) {
    await query.query('DROP INDEX media_owner_timeline_idx');
  }
}

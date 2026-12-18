import type { MigrationInterface, QueryRunner } from 'typeorm';

export class LocalMapRecognition1760000029000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE map_preferences
        ADD COLUMN IF NOT EXISTS automatic_since timestamptz,
        ADD COLUMN recognize_local boolean NOT NULL DEFAULT true;
      UPDATE map_preferences SET automatic_since = updated_at
        WHERE automatic AND automatic_since IS NULL;
      ALTER TABLE media_geocodes ADD COLUMN provider text NOT NULL DEFAULT 'photon'
        CHECK (provider IN ('photon', 'natural-earth'));
    `);
  }

  async down(query: QueryRunner) {
    await query.query(`
      ALTER TABLE media_geocodes DROP COLUMN provider;
      ALTER TABLE map_preferences DROP COLUMN recognize_local;
    `);
  }
}

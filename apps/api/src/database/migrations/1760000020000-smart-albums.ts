import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SmartAlbums1760000020000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE albums ADD COLUMN rules jsonb,
        ADD CONSTRAINT albums_smart_rules CHECK (
          rules IS NULL OR
          (jsonb_typeof(rules) = 'object' AND rules <> '{}'::jsonb AND cover_id IS NULL)
        )
    `);
  }

  async down(query: QueryRunner) {
    await query.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM albums WHERE rules IS NOT NULL) THEN
          RAISE EXCEPTION 'Conserva las reglas de los álbumes inteligentes antes de revertir';
        END IF;
      END $$;
      ALTER TABLE albums DROP COLUMN rules;
    `);
  }
}

import type { MigrationInterface, QueryRunner } from 'typeorm';

export class WebImport1760000011000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE import_jobs
        ALTER COLUMN fingerprint DROP NOT NULL,
        ADD COLUMN web_source jsonb,
        ADD COLUMN web_worker_pid integer,
        ADD COLUMN cancel_requested boolean NOT NULL DEFAULT false;
      ALTER TABLE import_entries ADD COLUMN error_code text;
      ALTER TABLE import_entries DROP CONSTRAINT import_entries_owner_id_media_id_fkey;
      ALTER TABLE import_entries ADD CONSTRAINT import_entries_owner_id_media_id_fkey
        FOREIGN KEY (owner_id, media_id) REFERENCES media(owner_id, id) ON DELETE SET NULL (media_id);
    `);
  }

  async down(query: QueryRunner) {
    await query.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM import_jobs WHERE web_source IS NOT NULL) THEN
          RAISE EXCEPTION 'Conserva el estado de las importaciones web antes de revertir';
        END IF;
      END $$;
      ALTER TABLE import_entries DROP COLUMN error_code;
      ALTER TABLE import_entries DROP CONSTRAINT import_entries_owner_id_media_id_fkey;
      ALTER TABLE import_entries ADD CONSTRAINT import_entries_owner_id_media_id_fkey
        FOREIGN KEY (owner_id, media_id) REFERENCES media(owner_id, id) ON DELETE CASCADE;
      ALTER TABLE import_jobs
        DROP COLUMN cancel_requested,
        DROP COLUMN web_worker_pid,
        DROP COLUMN web_source,
        ALTER COLUMN fingerprint SET NOT NULL;
    `);
  }
}

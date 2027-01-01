import type { MigrationInterface, QueryRunner } from 'typeorm';

const columns = `id, owner_id, sha256, folder_id, application, submitted_by, upload_id,
    original_name, mime, source_path, name, description, document_date, tags, state,
    created_at, updated_at, archived_at, trashed_at`;

// Same visibility rule as the baseline view; only the selected columns change.
const visibility = `FROM public.documents item
  WHERE ((owner_id = family_scope.owner()) AND (NOT (EXISTS ( SELECT 1
           FROM public.document_folder_retirements retired
          WHERE (retired.folder_id = item.folder_id)))) AND ((( SELECT family_scope.member_role() AS member_role) = 'administrator'::text) OR ((( SELECT family_scope.member_role() AS member_role) IS NOT NULL) AND (((state = 'published'::text) AND (trashed_at IS NULL) AND family_scope.folder_visible(folder_id) AND (NOT (EXISTS ( SELECT 1
           FROM public.document_removals request
          WHERE ((request.document_id = item.id) AND (request.user_id = family_scope.actor()) AND (request.state = 'pending'::text)))))) OR ((state = ANY (ARRAY['pending'::text, 'rejected'::text])) AND (submitted_by = family_scope.actor()))))))`;

// Optional expiry date for passports, IDs, residence permits, insurance and certificates.
export class DocumentExpiry1760000054000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
 ALTER TABLE public.documents ADD COLUMN expires_on date;
 CREATE OR REPLACE VIEW family_scope.documents WITH (security_barrier='true') AS
  SELECT ${columns}, expires_on ${visibility};
 CREATE INDEX documents_expiry ON public.documents(owner_id, expires_on)
  WHERE expires_on IS NOT NULL AND trashed_at IS NULL;
 `);
  }
  async down(runner: QueryRunner) {
    await runner.query(`
 DROP INDEX IF EXISTS public.documents_expiry;
 DROP VIEW family_scope.documents;
 CREATE VIEW family_scope.documents WITH (security_barrier='true') AS
  SELECT ${columns} ${visibility};
 DO $$ BEGIN
  IF to_regrole('photos_app') IS NOT NULL THEN
   GRANT SELECT ON TABLE family_scope.documents TO photos_app;
  END IF;
 END $$;
 ALTER TABLE public.documents DROP COLUMN expires_on;
 `);
  }
}

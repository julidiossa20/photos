import type { MigrationInterface, QueryRunner } from 'typeorm';

export const columns = `id, owner_id, sha256, folder_id, application, submitted_by, upload_id,
    original_name, mime, source_path, name, description, document_date, tags, state,
    created_at, updated_at, archived_at, trashed_at, expires_on`;

// Same visibility rule as the baseline view; only the selected columns change.
export const visibility = `FROM public.documents item
  WHERE ((owner_id = family_scope.owner()) AND (NOT (EXISTS ( SELECT 1
           FROM public.document_folder_retirements retired
          WHERE (retired.folder_id = item.folder_id)))) AND ((( SELECT family_scope.member_role() AS member_role) = 'administrator'::text) OR ((( SELECT family_scope.member_role() AS member_role) IS NOT NULL) AND (((state = 'published'::text) AND (trashed_at IS NULL) AND family_scope.folder_visible(folder_id) AND (NOT (EXISTS ( SELECT 1
           FROM public.document_removals request
          WHERE ((request.document_id = item.id) AND (request.user_id = family_scope.actor()) AND (request.state = 'pending'::text)))))) OR ((state = ANY (ARRAY['pending'::text, 'rejected'::text])) AND (submitted_by = family_scope.actor()))))))`;

/**
 * Logical inbox: organization state is independent of publication, archive and trash.
 * Existing documents keep their current placement and are marked as organized so that
 * nothing reappears as pending after the upgrade.
 */
export class DocumentOrganization1760000055000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
 CREATE TABLE public.document_import_batches(
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES public.libraries(id) ON DELETE CASCADE,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  label text NOT NULL DEFAULT '' CHECK(char_length(label)<=255),
  created_at timestamptz NOT NULL DEFAULT now());
 CREATE INDEX document_import_batches_owner ON public.document_import_batches(owner_id, created_at DESC);
 ALTER TABLE public.documents
  ADD COLUMN organization text NOT NULL DEFAULT 'organized'
   CHECK(organization IN ('pending','skipped','organized')),
  ADD COLUMN organized_at timestamptz,
  ADD COLUMN organized_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN import_batch_id uuid REFERENCES public.document_import_batches(id) ON DELETE SET NULL;
 ALTER TABLE public.documents ALTER COLUMN organization SET DEFAULT 'pending';
 CREATE INDEX documents_organization ON public.documents(owner_id, organization)
  WHERE trashed_at IS NULL AND organization <> 'organized';
 CREATE INDEX documents_import_batch ON public.documents(import_batch_id)
  WHERE import_batch_id IS NOT NULL;
 CREATE INDEX documents_sha256 ON public.documents(owner_id, sha256) WHERE trashed_at IS NULL;
 CREATE OR REPLACE VIEW family_scope.documents WITH (security_barrier='true') AS
  SELECT ${columns}, organization, organized_at, organized_by, import_batch_id ${visibility};
 DO $$ BEGIN IF to_regrole('photos_app') IS NOT NULL THEN
  GRANT SELECT,INSERT,UPDATE,DELETE ON public.document_import_batches TO photos_app;
 END IF; END $$;
 `);
  }
  async down(runner: QueryRunner) {
    await runner.query(`
 DROP VIEW family_scope.documents;
 CREATE VIEW family_scope.documents WITH (security_barrier='true') AS
  SELECT ${columns} ${visibility};
 DO $$ BEGIN IF to_regrole('photos_app') IS NOT NULL THEN
  GRANT SELECT ON TABLE family_scope.documents TO photos_app;
 END IF; END $$;
 DROP INDEX IF EXISTS public.documents_sha256;
 DROP INDEX IF EXISTS public.documents_import_batch;
 DROP INDEX IF EXISTS public.documents_organization;
 ALTER TABLE public.documents DROP COLUMN import_batch_id, DROP COLUMN organized_by,
  DROP COLUMN organized_at, DROP COLUMN organization;
 DROP TABLE public.document_import_batches;
 `);
  }
}

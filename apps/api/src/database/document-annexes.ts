import type { MigrationInterface, QueryRunner } from 'typeorm';
import { columns, visibility } from './document-organization.js';

const previous = `${columns}, organization, organized_at, organized_by, import_batch_id`;
// Members only see an annex while its main document is published and outside the trash.
const annexVisibility = `${visibility}
  AND (item.annex_of IS NULL OR (SELECT family_scope.member_role()) = 'administrator'
    OR EXISTS (SELECT 1 FROM public.documents parent WHERE parent.id = item.annex_of
      AND parent.owner_id = item.owner_id AND parent.state = 'published' AND parent.trashed_at IS NULL))`;

/**
 * Annexes are regular documents attached to a main document: they reuse storage,
 * deduplication, processing and search. Only one level is allowed and unlinking
 * never deletes files.
 */
export class DocumentAnnexes1760000057000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
 ALTER TABLE public.documents
  ADD COLUMN annex_of uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  ADD COLUMN annex_kind text CHECK(annex_kind IN ('payment_receipt','bank_proof','certificate',
   'apostille','translation','contract_annex','claim','evidence','other')),
  ADD COLUMN annex_label text CHECK(char_length(annex_label) <= 120),
  ADD COLUMN annex_position integer CHECK(annex_position >= 0),
  ADD CONSTRAINT documents_annex_self CHECK(annex_of IS NULL OR annex_of <> id),
  ADD CONSTRAINT documents_annex_kind CHECK((annex_of IS NULL) = (annex_kind IS NULL));
 CREATE INDEX documents_annexes ON public.documents(annex_of, annex_position, id)
  WHERE annex_of IS NOT NULL;
 CREATE INDEX documents_by_document_date ON public.documents(owner_id, document_date DESC, id DESC)
  WHERE trashed_at IS NULL;
 CREATE INDEX documents_by_expiry ON public.documents(owner_id, expires_on DESC, id DESC)
  WHERE trashed_at IS NULL AND expires_on IS NOT NULL;
 CREATE OR REPLACE VIEW family_scope.documents WITH (security_barrier='true') AS
  SELECT ${previous}, annex_of, annex_kind, annex_label, annex_position ${annexVisibility};
 `);
  }
  async down(runner: QueryRunner) {
    await runner.query(`
 DROP VIEW family_scope.documents;
 CREATE VIEW family_scope.documents WITH (security_barrier='true') AS
  SELECT ${previous} ${visibility};
 DO $$ BEGIN IF to_regrole('photos_app') IS NOT NULL THEN
  GRANT SELECT ON TABLE family_scope.documents TO photos_app;
 END IF; END $$;
 DROP INDEX IF EXISTS public.documents_by_expiry;
 DROP INDEX IF EXISTS public.documents_by_document_date;
 DROP INDEX IF EXISTS public.documents_annexes;
 ALTER TABLE public.documents DROP CONSTRAINT documents_annex_kind,
  DROP CONSTRAINT documents_annex_self, DROP COLUMN annex_position,
  DROP COLUMN annex_label, DROP COLUMN annex_kind, DROP COLUMN annex_of;
 `);
  }
}

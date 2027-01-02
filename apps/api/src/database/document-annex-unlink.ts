import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Deleting a main document nulls `annex_of` through the foreign key, but the annex
 * kept its kind, label and position and broke `documents_annex_kind`, so the delete
 * failed. The trigger clears the annex fields in the same update: the file stays as an
 * independent document and nothing is deleted. It only changes rows whose link is
 * removed, so existing data is untouched.
 */
export class DocumentAnnexUnlink1760000058000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
 CREATE FUNCTION public.documents_clear_annex() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog AS $$
 BEGIN
  NEW.annex_kind := NULL;
  NEW.annex_label := NULL;
  NEW.annex_position := NULL;
  RETURN NEW;
 END $$;
 CREATE TRIGGER documents_clear_annex BEFORE UPDATE OF annex_of ON public.documents
  FOR EACH ROW WHEN (NEW.annex_of IS NULL AND OLD.annex_of IS NOT NULL)
  EXECUTE FUNCTION public.documents_clear_annex();
 `);
  }
  async down(runner: QueryRunner) {
    await runner.query(`
 DROP TRIGGER IF EXISTS documents_clear_annex ON public.documents;
 DROP FUNCTION IF EXISTS public.documents_clear_annex();
 `);
  }
}

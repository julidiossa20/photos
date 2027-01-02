import type { MigrationInterface, QueryRunner } from 'typeorm';
export class RelationsAndBills1760000051000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
 ALTER TABLE home.bills DROP CONSTRAINT bills_recurrence_check,
 ADD CONSTRAINT bills_recurrence_check CHECK (recurrence IN (1,2,3,4,6,12));
 CREATE TABLE public.document_links(
 first_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
 second_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('related','apostille','annex','translation','certificate','complement','other')),
 note text NOT NULL DEFAULT '' CHECK(char_length(note)<=1000),
 PRIMARY KEY(first_id,second_id), CHECK(first_id<second_id));
 CREATE INDEX document_links_reverse ON public.document_links(second_id);
 DO $$ BEGIN IF to_regrole('photos_app') IS NOT NULL THEN
 GRANT SELECT,INSERT,UPDATE,DELETE ON public.document_links TO photos_app;
 END IF; END $$;
 `);
  }
  async down() {
    throw new Error(
      'La reversión requiere conservar los vínculos y las frecuencias existentes.',
    );
  }
}

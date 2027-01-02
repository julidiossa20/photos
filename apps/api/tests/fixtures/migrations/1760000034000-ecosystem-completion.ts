import type { MigrationInterface, QueryRunner } from 'typeorm';

export class EcosystemCompletion1760000034000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE home.contributions ADD COLUMN kind text NOT NULL DEFAULT 'deposit'
        CHECK (kind IN ('deposit','withdrawal'));
      ALTER TABLE home.shopping_items ADD COLUMN generation_key text;
      CREATE UNIQUE INDEX home_generated_items ON home.shopping_items(owner_id,list_id,generation_key)
        WHERE generation_key IS NOT NULL AND deleted_at IS NULL;
      ALTER TABLE home.bills ADD COLUMN generated_from uuid;
      WITH lineage AS (
        SELECT id,owner_id,lag(id) OVER(PARTITION BY owner_id,series_id ORDER BY due,id) AS previous
        FROM home.bills
      ) UPDATE home.bills bill SET generated_from=lineage.previous FROM lineage
        WHERE bill.id=lineage.id AND bill.owner_id=lineage.owner_id AND bill.id<>bill.series_id;
      ALTER TABLE home.movements DROP CONSTRAINT movements_bill_id_key;
      CREATE UNIQUE INDEX home_active_payment ON home.movements(bill_id) WHERE bill_id IS NOT NULL AND deleted_at IS NULL;
      CREATE TABLE public.document_folder_retirements (
        folder_id uuid PRIMARY KEY, owner_id uuid NOT NULL, root_id uuid NOT NULL,
        actor_id uuid NOT NULL, retired_at timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY(owner_id,folder_id) REFERENCES public.album_folders(owner_id,id),
        FOREIGN KEY(owner_id,root_id) REFERENCES public.album_folders(owner_id,id)
      );
      CREATE INDEX document_retired_roots ON public.document_folder_retirements(owner_id,root_id);
      ALTER TABLE public.document_processing ADD COLUMN text_status text NOT NULL DEFAULT 'unknown'
        CHECK (text_status IN ('unknown','complete','partial','unavailable'));
      ALTER TABLE public.document_processing ADD COLUMN total_pages integer CHECK (total_pages > 0);
      CREATE OR REPLACE VIEW family_scope.document_folders WITH (security_barrier = true) AS
        SELECT item.* FROM public.album_folders item WHERE owner_id=family_scope.owner()
          AND application='documents' AND family_scope.folder_visible(id)
          AND NOT EXISTS (SELECT 1 FROM public.document_folder_retirements retired WHERE retired.folder_id=item.id);
      CREATE OR REPLACE VIEW family_scope.documents WITH (security_barrier = true) AS
        SELECT item.* FROM public.documents item WHERE owner_id = family_scope.owner()
          AND NOT EXISTS (SELECT 1 FROM public.document_folder_retirements retired WHERE retired.folder_id=item.folder_id) AND
          ((SELECT family_scope.member_role()) = 'administrator' OR (
            (SELECT family_scope.member_role()) IS NOT NULL AND (
              (state = 'published' AND trashed_at IS NULL AND family_scope.folder_visible(folder_id)
                AND NOT EXISTS (
                  SELECT 1 FROM public.document_removals request WHERE request.document_id=item.id
                    AND request.user_id=family_scope.actor() AND request.state='pending'
                ))
              OR (state IN ('pending','rejected') AND submitted_by=family_scope.actor())
            )
          ));
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT, INSERT, DELETE ON public.document_folder_retirements TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down() {
    throw new Error('Restaura una copia coordinada para revertir estos datos.');
  }
}

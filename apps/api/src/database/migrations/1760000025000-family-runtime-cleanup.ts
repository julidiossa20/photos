import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FamilyRuntimeCleanup1760000025000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      DROP FUNCTION family_scope.folder_permission(uuid);
      DROP FUNCTION family_scope.access_decision(uuid[], jsonb);

      CREATE OR REPLACE FUNCTION family_scope.job_allowed(target uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN family_scope.member_role() = 'administrator' AND EXISTS (
          SELECT 1 FROM public.import_jobs WHERE owner_id = family_scope.owner() AND id = target
        );
      CREATE OR REPLACE VIEW family_scope.import_jobs WITH (security_barrier = true) AS
        SELECT job.* FROM public.import_jobs job WHERE owner_id = family_scope.owner()
          AND family_scope.member_role() = 'administrator' WITH LOCAL CHECK OPTION;

      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          REVOKE ALL ON public.family_folder_access, public.family_album_access, public.family_photo_access FROM photos_app;
        END IF;
      END $$;
    `);
  }

  async down() {
    throw new Error(
      'Recupera una copia coordinada para revertir el esquema familiar.',
    );
  }
}

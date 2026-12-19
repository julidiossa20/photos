import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ApplicationAccess1760000032000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE public.application_access (
        user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
        application text CHECK (application IN ('photos','documents','home')),
        enabled boolean NOT NULL,
        PRIMARY KEY(user_id,application)
      );
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT, INSERT, UPDATE ON public.application_access TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down() {
    throw new Error(
      'Restaura una copia coordinada para revertir las asignaciones de aplicaciones.',
    );
  }
}

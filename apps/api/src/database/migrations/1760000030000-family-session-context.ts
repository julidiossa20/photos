import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FamilySessionContext1760000030000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE public.sessions
        ADD COLUMN family_effective_user uuid REFERENCES public.users(id),
        ADD COLUMN family_context_id uuid,
        ADD CONSTRAINT family_session_context CHECK (
          family_effective_user IS NULL OR
          (family_context_id IS NOT NULL AND family_effective_user <> user_id AND NOT family_admin_mode)
        );
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT (family_effective_user, family_context_id),
            UPDATE (family_effective_user, family_context_id) ON public.sessions TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down(query: QueryRunner) {
    await query.query(`
      ALTER TABLE public.sessions DROP CONSTRAINT family_session_context,
        DROP COLUMN family_effective_user, DROP COLUMN family_context_id;
    `);
  }
}

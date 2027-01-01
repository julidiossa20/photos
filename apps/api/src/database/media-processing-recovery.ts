import type { MigrationInterface, QueryRunner } from 'typeorm';

const columns = `media_id, owner_id, status, attempts, available_at, lease_until,
    lease_token, photo_hash`;

// Same visibility rule as the baseline view; only the selected columns change.
const visibility = `FROM public.processing_jobs job
  WHERE ((owner_id = family_scope.owner()) AND (( SELECT family_scope.member_role() AS member_role) IS NOT NULL) AND (media_id IN ( SELECT media.id
           FROM family_scope.media
          WHERE (media.contribution_state = 'published'::text))))
  WITH LOCAL CHECK OPTION`;

/**
 * Keeps a sanitized failure category per job and bounds automatic recovery of
 * missing derivatives, so a deleted preview cannot requeue work on every request.
 */
export class MediaProcessingRecovery1760000056000
  implements MigrationInterface
{
  async up(runner: QueryRunner) {
    await runner.query(`
 ALTER TABLE public.processing_jobs
  ADD COLUMN last_error text CONSTRAINT processing_jobs_last_error_check CHECK (last_error = ANY (ARRAY['unsupported'::text, 'corrupt'::text, 'timeout'::text, 'space'::text, 'permission'::text, 'storage'::text, 'playback'::text, 'unknown'::text])),
  ADD COLUMN recovery_attempts integer DEFAULT 0 NOT NULL CONSTRAINT processing_jobs_recovery_attempts_check CHECK (recovery_attempts >= 0),
  ADD COLUMN recovered_at timestamp with time zone;
 CREATE OR REPLACE VIEW family_scope.processing_jobs WITH (security_barrier='true') AS
  SELECT ${columns}, last_error, recovery_attempts, recovered_at ${visibility};
 `);
  }
  async down(runner: QueryRunner) {
    await runner.query(`
 DROP VIEW family_scope.processing_jobs;
 CREATE VIEW family_scope.processing_jobs WITH (security_barrier='true') AS
  SELECT ${columns} ${visibility};
 DO $$ BEGIN
  IF to_regrole('photos_app') IS NOT NULL THEN
   GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.processing_jobs TO photos_app;
  END IF;
 END $$;
 ALTER TABLE public.processing_jobs
  DROP COLUMN recovered_at,
  DROP COLUMN recovery_attempts,
  DROP COLUMN last_error;
 `);
  }
}

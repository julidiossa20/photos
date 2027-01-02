import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Android identity of this deployment (single row, included in database
 * backups) and the build computer: one-time pairing codes, the paired helper
 * (token stored only as a SHA-256 hash) and the persistent job queue. Partial
 * unique indexes keep at most one active job and one active helper.
 * Only new tables are added; existing data is untouched.
 */
export class AndroidBuilder1760000061000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
 CREATE TABLE public.android_identity (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  instance_id uuid NOT NULL,
  application_id text NOT NULL
   CHECK (application_id ~ '^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+$' AND char_length(application_id) <= 255),
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 50),
  ca_pem text CHECK (char_length(ca_pem) <= 16000 AND ca_pem NOT LIKE '%PRIVATE KEY%'),
  signer_sha256 text CHECK (signer_sha256 ~ '^[0-9a-f]{64}$'),
  locked_at timestamptz,
  last_version_code integer NOT NULL DEFAULT 0 CHECK (last_version_code >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
 );
 CREATE TABLE public.android_build_pairings (
  code_hash text PRIMARY KEY CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
 );
 CREATE TABLE public.android_build_runners (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  helper_version text CHECK (char_length(helper_version) <= 40),
  paired_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
 );
 CREATE UNIQUE INDEX android_build_runners_active
  ON public.android_build_runners ((true)) WHERE revoked_at IS NULL;
 CREATE TABLE public.android_build_jobs (
  id uuid PRIMARY KEY,
  status text NOT NULL
   CHECK (status IN ('queued','claimed','running','published','failed','cancelled')),
  branch text CHECK (char_length(branch) BETWEEN 1 AND 128),
  revision text CHECK (revision ~ '^[0-9a-f]{40}$'),
  runner_id uuid REFERENCES public.android_build_runners(id) ON DELETE SET NULL,
  requested_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  stage text CHECK (stage IN ('deployment','source','web','capacitor','gradle','sign','upload','publish')),
  percent smallint CHECK (percent BETWEEN 0 AND 100),
  stages jsonb NOT NULL DEFAULT '{}'::jsonb,
  message text CHECK (char_length(message) <= 300),
  notice text CHECK (char_length(notice) <= 300),
  error text CHECK (char_length(error) <= 1000),
  version_name text CHECK (char_length(version_name) <= 40),
  version_code integer CHECK (version_code > 0),
  log_tail text CHECK (octet_length(log_tail) <= 65536),
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  heartbeat_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
 );
 CREATE UNIQUE INDEX android_build_jobs_active
  ON public.android_build_jobs ((true)) WHERE status IN ('queued','claimed','running');
 CREATE INDEX android_build_jobs_created ON public.android_build_jobs(created_at DESC);
 DO $$ BEGIN IF to_regrole('photos_app') IS NOT NULL THEN
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.android_identity,
   public.android_build_pairings,
   public.android_build_runners, public.android_build_jobs TO photos_app;
 END IF; END $$;
 `);
  }
  async down(runner: QueryRunner) {
    await runner.query(`
 DROP TABLE IF EXISTS public.android_build_jobs;
 DROP TABLE IF EXISTS public.android_build_runners;
 DROP TABLE IF EXISTS public.android_build_pairings;
 DROP TABLE IF EXISTS public.android_identity;
 `);
  }
}

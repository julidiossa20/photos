import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Resumable uploads from the Android app. Each row tracks one file sent in
 * chunks to a temporary file in the media volume staging area. Completed rows
 * stay as a receipt, so a retry or a file the person already deleted is not
 * imported again. Only a new table is added; existing data is untouched.
 */
export class UploadSessions1760000059000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
 CREATE TABLE public.upload_sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  library_id uuid NOT NULL REFERENCES public.libraries(id) ON DELETE CASCADE,
  client_upload_id uuid NOT NULL,
  target text NOT NULL CHECK (target IN ('media','document')),
  file_name text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
  mime_type text NOT NULL CHECK (char_length(mime_type) BETWEEN 1 AND 160),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  received_bytes bigint NOT NULL DEFAULT 0
   CHECK (received_bytes >= 0 AND received_bytes <= size_bytes),
  last_modified timestamptz,
  client_sha256 text CHECK (client_sha256 ~ '^[0-9a-f]{64}$'),
  sha256 text CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'open'
   CHECK (status IN ('open','processing','completed','failed')),
  writer_until timestamptz,
  lease_until timestamptz,
  result jsonb,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT upload_sessions_client UNIQUE (user_id, client_upload_id)
 );
 CREATE INDEX upload_sessions_expiry ON public.upload_sessions(expires_at);
 CREATE INDEX upload_sessions_open ON public.upload_sessions(user_id)
  WHERE status IN ('open','processing');
 CREATE INDEX upload_sessions_content ON public.upload_sessions(library_id, target, sha256)
  WHERE status = 'completed';
 DO $$ BEGIN IF to_regrole('photos_app') IS NOT NULL THEN
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.upload_sessions TO photos_app;
 END IF; END $$;
 `);
  }
  async down(runner: QueryRunner) {
    await runner.query('DROP TABLE IF EXISTS public.upload_sessions;');
  }
}

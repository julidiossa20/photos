import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Receipts uploaded from a Home bill or movement. The upload session keeps the
 * record it belongs to, and a link that cannot be made yet stays in
 * home.receipt_links until Home retries it. Only nullable columns and a new
 * table are added; existing data is untouched.
 */
export class ReceiptLinks1760000060000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
 ALTER TABLE public.upload_sessions
  ADD COLUMN link_kind text,
  ADD COLUMN link_id uuid,
  ADD CONSTRAINT upload_sessions_link CHECK (
   (link_kind IS NULL AND link_id IS NULL)
   OR (link_kind IN ('bill','movement') AND link_id IS NOT NULL AND target = 'document')
  );
 CREATE TABLE home.receipt_links (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES public.libraries(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  target_kind text NOT NULL CHECK (target_kind IN ('bill','movement')),
  target_id uuid NOT NULL,
  upload_id uuid,
  reason text NOT NULL CHECK (reason IN
   ('document_pending','document_missing','target_missing','access_denied','failed')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT receipt_links_target UNIQUE (owner_id, document_id, target_kind, target_id)
 );
 CREATE INDEX receipt_links_owner ON home.receipt_links(owner_id, created_at);
 DO $$ BEGIN IF to_regrole('photos_app') IS NOT NULL THEN
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE home.receipt_links TO photos_app;
 END IF; END $$;
 `);
  }
  async down(runner: QueryRunner) {
    await runner.query(`
 DROP TABLE IF EXISTS home.receipt_links;
 ALTER TABLE public.upload_sessions
  DROP CONSTRAINT IF EXISTS upload_sessions_link,
  DROP COLUMN IF EXISTS link_id,
  DROP COLUMN IF EXISTS link_kind;
 `);
  }
}

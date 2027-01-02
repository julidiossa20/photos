import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Documents1760000031000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE public.media_objects DROP CONSTRAINT media_objects_mime_check,
        ADD CHECK (mime IN ('image/jpeg','image/png','video/mp4','application/pdf','text/plain','text/csv',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          'application/vnd.oasis.opendocument.text','application/vnd.oasis.opendocument.spreadsheet',
          'application/vnd.oasis.opendocument.presentation'));
      ALTER TABLE public.album_folders ADD COLUMN application text NOT NULL DEFAULT 'photos'
        CHECK (application IN ('photos', 'documents')),
        ADD UNIQUE (owner_id, id, application),
        ADD FOREIGN KEY (owner_id, parent_id, application) REFERENCES public.album_folders(owner_id, id, application);
      DROP INDEX public.album_folders_name_idx;
      CREATE UNIQUE INDEX album_folders_name_idx ON public.album_folders(owner_id, application, parent_id, lower(name))
        NULLS NOT DISTINCT;
      CREATE OR REPLACE VIEW family_scope.album_folders WITH (security_barrier = true) AS
        SELECT item.* FROM public.album_folders item WHERE owner_id = family_scope.owner()
          AND application = 'photos' AND family_scope.folder_visible(id) WITH LOCAL CHECK OPTION;

      CREATE FUNCTION public.photos_require_photo_folder() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.folder_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.album_folders WHERE owner_id=NEW.owner_id AND id=NEW.folder_id AND application='photos'
        ) THEN RAISE EXCEPTION 'Invalid photo folder' USING ERRCODE='23514'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER albums_photo_folder BEFORE INSERT OR UPDATE OF folder_id, owner_id ON public.albums
        FOR EACH ROW EXECUTE FUNCTION public.photos_require_photo_folder();
      CREATE TRIGGER media_photo_folder BEFORE INSERT OR UPDATE OF folder_id, owner_id ON public.family_folder_media
        FOR EACH ROW EXECUTE FUNCTION public.photos_require_photo_folder();

      CREATE TABLE public.documents (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL,
        sha256 char(64) NOT NULL,
        folder_id uuid NOT NULL,
        application text GENERATED ALWAYS AS ('documents'::text) STORED,
        submitted_by uuid NOT NULL REFERENCES public.users(id),
        upload_id uuid NOT NULL,
        original_name varchar(255) NOT NULL,
        mime text NOT NULL,
        source_path varchar(1024),
        name varchar(255) NOT NULL,
        description text NOT NULL DEFAULT '',
        document_date date,
        tags text[] NOT NULL DEFAULT '{}',
        state text NOT NULL CHECK (state IN ('pending','published','rejected')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        archived_at timestamptz,
        trashed_at timestamptz,
        UNIQUE (owner_id,id),
        UNIQUE (owner_id,submitted_by,upload_id),
        FOREIGN KEY (owner_id,sha256) REFERENCES public.media_objects(owner_id,sha256) ON DELETE RESTRICT,
        FOREIGN KEY (owner_id,folder_id,application) REFERENCES public.album_folders(owner_id,id,application)
      );
      CREATE INDEX documents_by_folder ON public.documents(owner_id,folder_id,created_at DESC,id DESC);
      CREATE INDEX documents_by_date ON public.documents(owner_id,created_at DESC,id DESC);
      CREATE INDEX documents_by_original ON public.documents(owner_id,sha256);
      CREATE TABLE public.document_favorites (
        document_id uuid REFERENCES public.documents(id) ON DELETE CASCADE,
        user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
        PRIMARY KEY(document_id,user_id)
      );
      CREATE TABLE public.document_removals (
        document_id uuid REFERENCES public.documents(id) ON DELETE CASCADE,
        user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
        state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','approved','rejected')),
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(document_id,user_id)
      );
      CREATE TABLE public.document_history (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
        actor_id uuid NOT NULL,
        effective_id uuid NOT NULL,
        action text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX document_history_order ON public.document_history(document_id,id DESC);
      CREATE TABLE public.document_processing (
        document_id uuid PRIMARY KEY REFERENCES public.documents(id) ON DELETE CASCADE,
        status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','queued','ready','failed')),
        page_count integer CHECK (page_count BETWEEN 1 AND 100),
        content text NOT NULL DEFAULT '',
        queued_at timestamptz,
        ticket uuid,
        CHECK ((status = 'queued') = (ticket IS NOT NULL AND queued_at IS NOT NULL))
      );
      CREATE INDEX documents_content_search ON public.document_processing USING gin (to_tsvector('simple',content));

      CREATE VIEW family_scope.document_folders WITH (security_barrier = true) AS
        SELECT item.* FROM public.album_folders item WHERE owner_id=family_scope.owner()
          AND application='documents' AND family_scope.folder_visible(id);
      CREATE VIEW family_scope.documents WITH (security_barrier = true) AS
        SELECT item.* FROM public.documents item WHERE owner_id = family_scope.owner() AND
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
          GRANT SELECT, INSERT, UPDATE ON public.documents, public.document_processing TO photos_app;
          GRANT SELECT, INSERT, DELETE ON public.document_favorites TO photos_app;
          GRANT SELECT, INSERT, UPDATE ON public.document_removals TO photos_app;
          GRANT SELECT, INSERT ON public.document_history TO photos_app;
          GRANT SELECT ON family_scope.documents, family_scope.document_folders TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down() {
    throw new Error(
      'Recupera una copia coordinada para revertir el catálogo documental.',
    );
  }
}

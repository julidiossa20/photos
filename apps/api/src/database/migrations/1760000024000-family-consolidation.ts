import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FamilyConsolidation1760000024000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      DO $migration$
      DECLARE previous uuid; historical uuid; occupied integer;
      BEGIN
        SELECT id INTO previous FROM public.libraries WHERE personal_owner IS NULL;
        SELECT count(*), min(id::text)::uuid INTO occupied, historical FROM public.libraries legacy
          WHERE legacy.personal_owner IS NOT NULL AND (
            EXISTS (SELECT 1 FROM public.media_objects WHERE owner_id = legacy.id) OR
            EXISTS (SELECT 1 FROM public.albums WHERE owner_id = legacy.id) OR
            EXISTS (SELECT 1 FROM public.album_folders WHERE owner_id = legacy.id) OR
            EXISTS (SELECT 1 FROM public.media_tags WHERE owner_id = legacy.id) OR
            EXISTS (SELECT 1 FROM public.import_jobs WHERE owner_id = legacy.id) OR
            EXISTS (SELECT 1 FROM public.photo_groups WHERE owner_id = legacy.id)
          );
        IF occupied = 1 AND NOT (
          EXISTS (SELECT 1 FROM public.media_objects WHERE owner_id = previous) OR
          EXISTS (SELECT 1 FROM public.albums WHERE owner_id = previous) OR
          EXISTS (SELECT 1 FROM public.album_folders WHERE owner_id = previous) OR
          EXISTS (SELECT 1 FROM public.media_tags WHERE owner_id = previous) OR
          EXISTS (SELECT 1 FROM public.import_jobs WHERE owner_id = previous) OR
          EXISTS (SELECT 1 FROM public.photo_groups WHERE owner_id = previous) OR
          EXISTS (SELECT 1 FROM public.media_metadata_batches WHERE owner_id = previous) OR
          EXISTS (SELECT 1 FROM public.media_review_resume WHERE owner_id = previous)
        ) THEN
          DROP INDEX public.libraries_single_family;
          UPDATE public.libraries SET personal_owner = NULL WHERE id = historical;
          UPDATE public.family_members SET library_id = historical WHERE library_id = previous;
          UPDATE public.family_admin_history SET library_id = historical WHERE library_id = previous;
          DELETE FROM public.libraries WHERE id = previous;
          CREATE UNIQUE INDEX libraries_single_family ON public.libraries ((true)) WHERE personal_owner IS NULL;

          UPDATE public.processing_jobs job SET status = 'pending', attempts = 0, available_at = now(), lease_token = NULL, lease_until = NULL
          FROM public.media item JOIN public.media_objects object USING (owner_id,sha256)
          WHERE job.owner_id = historical AND item.owner_id = historical AND job.media_id = item.id AND object.mime = 'video/mp4';
        END IF;
      END $migration$;

      ALTER TABLE public.sessions ADD COLUMN family_admin_mode boolean NOT NULL DEFAULT false;
      UPDATE public.family_members SET role = 'reader', accepted = true WHERE role <> 'administrator' OR NOT accepted;
      INSERT INTO public.family_members (library_id, user_id, role, accepted)
        SELECT library.id, account.id, CASE WHEN account.role = 'ADMIN' THEN 'administrator' ELSE 'reader' END, true
        FROM public.users account CROSS JOIN public.libraries library
        WHERE library.personal_owner IS NULL AND account.state IN ('active','suspended')
        ON CONFLICT (library_id, user_id) DO NOTHING;
      UPDATE public.family_members membership SET role = 'administrator', accepted = true
        FROM public.users account WHERE account.id = membership.user_id AND account.role = 'ADMIN';
      ALTER TABLE public.family_members ADD CHECK (role IN ('administrator','reader'));

      CREATE TABLE public.family_root_permissions (
        owner_id uuid, folder_id uuid, user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
        level text NOT NULL CHECK (level IN ('view','organize')),
        PRIMARY KEY (owner_id, folder_id, user_id),
        FOREIGN KEY (owner_id, folder_id) REFERENCES public.album_folders(owner_id,id) ON DELETE CASCADE
      );
      CREATE INDEX family_permissions_user ON public.family_root_permissions (owner_id,user_id,folder_id);
      CREATE TABLE public.family_folder_media (
        owner_id uuid, folder_id uuid, media_id uuid,
        PRIMARY KEY (owner_id,folder_id,media_id),
        FOREIGN KEY (owner_id,folder_id) REFERENCES public.album_folders(owner_id,id) ON DELETE CASCADE,
        FOREIGN KEY (owner_id,media_id) REFERENCES public.media(owner_id,id) ON DELETE CASCADE
      );
      CREATE INDEX family_folder_media_by_photo ON public.family_folder_media(owner_id,media_id,folder_id);
      CREATE TABLE public.family_favorites (
        owner_id uuid, media_id uuid, user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
        PRIMARY KEY (owner_id,media_id,user_id),
        FOREIGN KEY (owner_id,media_id) REFERENCES public.media(owner_id,id) ON DELETE CASCADE
      );
      INSERT INTO public.family_favorites (owner_id,media_id,user_id)
        SELECT item.owner_id,item.id,account.id FROM public.media item
        JOIN public.libraries library ON library.id = item.owner_id AND library.personal_owner IS NULL
        JOIN public.users account ON account.id = item.owner_id WHERE item.favorite;
      CREATE TABLE public.family_removals (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES public.libraries(id),
        media_id uuid NOT NULL, user_id uuid NOT NULL, title text NOT NULL, requested_at timestamptz NOT NULL DEFAULT now(),
        references_at_request uuid[] NOT NULL,
        state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','rejected','resolved')),
        hidden boolean NOT NULL DEFAULT true, decided_at timestamptz, decided_by uuid,
        removed_folders uuid[] NOT NULL DEFAULT '{}', removed_albums uuid[] NOT NULL DEFAULT '{}'
      );
      CREATE UNIQUE INDEX family_removal_pending ON public.family_removals(owner_id,media_id,user_id) WHERE state = 'pending';
      CREATE INDEX family_removal_hidden ON public.family_removals(owner_id,media_id,user_id) WHERE hidden;
      CREATE TABLE public.family_contributions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES public.libraries(id),
        media_id uuid NOT NULL, user_id uuid NOT NULL, source_key text NOT NULL, title text NOT NULL,
        sha256 text NOT NULL, submitted_at timestamptz NOT NULL DEFAULT now(),
        state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','published','rejected')),
        suggested_folders uuid[] NOT NULL DEFAULT '{}', approved_folders uuid[] NOT NULL DEFAULT '{}', approved_albums uuid[] NOT NULL DEFAULT '{}',
        decided_at timestamptz, decided_by uuid, processing_status text,
        UNIQUE (owner_id,user_id,source_key)
      );
      CREATE INDEX family_contributions_user ON public.family_contributions(owner_id,user_id,id DESC);
      CREATE INDEX family_contributions_pending ON public.family_contributions(owner_id,media_id,id) WHERE state = 'pending';
      INSERT INTO public.family_contributions(owner_id,media_id,user_id,source_key,title,sha256,submitted_at,state)
        SELECT media.owner_id,media.id,media.submitted_by,'legacy:' || media.id,
          COALESCE(media.metadata->>'title',media.metadata->>'originalName','Archivo'),
          media.sha256,media.sort_at,media.contribution_state
        FROM public.media JOIN public.libraries library ON library.id = media.owner_id
        WHERE library.personal_owner IS NULL AND media.submitted_by IS NOT NULL;

      CREATE OR REPLACE FUNCTION family_scope.member_role() RETURNS text LANGUAGE sql STABLE
        RETURN (SELECT CASE WHEN member.role = 'administrator' AND current_setting('photos.family_admin', true) = 'on'
          THEN 'administrator' ELSE 'reader' END FROM public.family_members member JOIN public.users account ON account.id = member.user_id
          WHERE library_id = family_scope.owner() AND user_id = family_scope.actor()
            AND accepted AND account.state = 'active' AND NOT account.password_temporary);

      CREATE FUNCTION family_scope.root(target uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
        WITH RECURSIVE tree(id,parent_id) AS (
          SELECT id,parent_id FROM public.album_folders WHERE owner_id = family_scope.owner() AND id = target
          UNION SELECT folder.id,folder.parent_id FROM public.album_folders folder JOIN tree ON tree.parent_id = folder.id
            WHERE folder.owner_id = family_scope.owner()
        ) SELECT id FROM tree WHERE parent_id IS NULL
      $$;
      CREATE FUNCTION family_scope.folder_level(target uuid) RETURNS text LANGUAGE sql STABLE
        RETURN (SELECT level FROM public.family_root_permissions WHERE owner_id = family_scope.owner()
          AND folder_id = family_scope.root(target) AND user_id = family_scope.actor());
      CREATE OR REPLACE FUNCTION family_scope.folder_visible(target uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN family_scope.member_role() = 'administrator' OR
          (family_scope.member_role() IS NOT NULL AND family_scope.folder_level(target) IS NOT NULL);
      CREATE OR REPLACE FUNCTION family_scope.album_permission(target uuid, require_grant boolean) RETURNS boolean LANGUAGE sql STABLE
        RETURN COALESCE((SELECT family_scope.folder_level(folder_id) IS NOT NULL FROM public.albums
          WHERE owner_id = family_scope.owner() AND id = target), false);
      CREATE OR REPLACE FUNCTION family_scope.album_writable(target uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN family_scope.member_role() = 'administrator' OR COALESCE((SELECT family_scope.folder_level(folder_id) = 'organize'
          FROM public.albums WHERE owner_id = family_scope.owner() AND id = target), false);
      CREATE FUNCTION family_scope.media_in_root(target uuid, root_id uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN EXISTS (SELECT 1 FROM public.family_folder_media link
          WHERE link.owner_id = family_scope.owner() AND link.media_id = target AND family_scope.root(link.folder_id) = root_id)
          OR EXISTS (SELECT 1 FROM public.album_media link JOIN public.albums album
          ON album.owner_id = link.owner_id AND album.id = link.album_id AND album.rules IS NULL
          WHERE link.owner_id = family_scope.owner() AND link.media_id = target AND family_scope.root(album.folder_id) = root_id);
      CREATE OR REPLACE FUNCTION family_scope.media_allowed(target uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN EXISTS (
          SELECT 1 FROM public.media item WHERE item.owner_id = family_scope.owner() AND item.id = target
            AND item.contribution_state = 'published' AND (
              family_scope.member_role() = 'administrator' OR (
                family_scope.member_role() IS NOT NULL AND item.trashed_at IS NULL
                AND NOT EXISTS (SELECT 1 FROM public.family_removals request WHERE request.owner_id = item.owner_id
                  AND request.media_id = item.id AND request.user_id = family_scope.actor() AND request.hidden)
                AND (EXISTS (SELECT 1 FROM public.family_folder_media link WHERE link.owner_id = item.owner_id
                  AND link.media_id = item.id AND family_scope.folder_level(link.folder_id) IS NOT NULL)
                OR EXISTS (SELECT 1 FROM public.album_media link JOIN public.albums album
                  ON album.owner_id = link.owner_id AND album.id = link.album_id AND album.rules IS NULL
                  WHERE link.owner_id = item.owner_id AND link.media_id = item.id AND family_scope.album_permission(album.id,true)))
              )
            )
        );
      CREATE OR REPLACE FUNCTION family_scope.submit_media() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.owner_id = family_scope.owner() AND current_setting('photos.family_intake', true) = 'on' AND family_scope.member_role() <> 'administrator' THEN
          NEW.contribution_state := 'pending';
          NEW.submitted_by := family_scope.actor();
        END IF;
        RETURN NEW;
      END $$;
      CREATE OR REPLACE VIEW family_scope.media WITH (security_barrier = true) AS
        SELECT item.* FROM public.media item WHERE owner_id = family_scope.owner() AND (
          family_scope.media_allowed(id) OR (
            current_setting('photos.family_intake', true) = 'on' AND submitted_by = family_scope.actor()
          )
        ) WITH LOCAL CHECK OPTION;

      CREATE VIEW family_scope.family_folder_media WITH (security_barrier = true) AS
        SELECT item.* FROM public.family_folder_media item WHERE owner_id = family_scope.owner()
          AND family_scope.folder_visible(folder_id) AND family_scope.media_allowed(media_id);
      CREATE OR REPLACE VIEW family_scope.media_sources WITH (security_barrier = true) AS
        SELECT item.* FROM public.media_sources item WHERE owner_id = family_scope.owner()
          AND family_scope.member_role() = 'administrator' WITH LOCAL CHECK OPTION;

      CREATE OR REPLACE FUNCTION public.photos_initialize_library() RETURNS trigger
        LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
      BEGIN
        IF NEW.role = 'ADMIN' THEN
          INSERT INTO public.family_members
            SELECT id, NEW.id, 'administrator', true FROM public.libraries WHERE personal_owner IS NULL
            ON CONFLICT (library_id, user_id) DO UPDATE SET role = 'administrator', accepted = true;
        END IF;
        RETURN NEW;
      END $$;

      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT ON family_scope.family_folder_media TO photos_app;
          GRANT SELECT (family_admin_mode), UPDATE (family_admin_mode) ON public.sessions TO photos_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON public.family_root_permissions, public.family_favorites,
            public.family_contributions, public.family_removals, public.family_folder_media TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down() {
    throw new Error(
      'Recupera una copia coordinada para revertir la consolidación.',
    );
  }
}

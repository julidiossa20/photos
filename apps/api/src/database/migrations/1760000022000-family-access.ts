import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FamilyAccess1760000022000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE users ADD COLUMN state text NOT NULL DEFAULT 'active'
        CHECK (state IN ('pending','active','rejected','suspended')),
        ADD COLUMN password_temporary boolean NOT NULL DEFAULT false,
        ADD COLUMN last_access timestamptz,
        ADD COLUMN authorization_epoch bigint NOT NULL DEFAULT 0;
      CREATE TABLE family_registration (
        singleton boolean PRIMARY KEY CHECK (singleton),
        enabled boolean NOT NULL DEFAULT true
      );
      INSERT INTO family_registration (singleton) VALUES (true);
      CREATE TABLE family_admin_history (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
        actor_id uuid NOT NULL,
        target_id uuid,
        action text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE family_folder_access (
        owner_id uuid, folder_id uuid, members uuid[] NOT NULL,
        PRIMARY KEY (owner_id, folder_id),
        FOREIGN KEY (owner_id, folder_id) REFERENCES album_folders(owner_id, id) ON DELETE CASCADE
      );
      ALTER TABLE media ADD COLUMN contribution_state text NOT NULL DEFAULT 'published'
        CHECK (contribution_state IN ('pending','published','rejected')),
        ADD COLUMN submitted_by uuid REFERENCES users(id) ON DELETE SET NULL;
      CREATE INDEX media_family_pending ON media(owner_id, sort_at DESC, id) WHERE contribution_state = 'pending';

      -- Snapshot the previously shared albums' audiences. Personal libraries keep their existing rules.
      INSERT INTO family_album_access (owner_id, album_id, members)
      SELECT album.owner_id, album.id, ARRAY(SELECT member.user_id FROM family_members member
        WHERE member.library_id = album.owner_id AND member.accepted)
      FROM albums album JOIN libraries library ON library.id = album.owner_id
      WHERE library.personal_owner IS NULL ON CONFLICT DO NOTHING;

      CREATE OR REPLACE FUNCTION family_scope.member_role() RETURNS text LANGUAGE sql STABLE
        RETURN (SELECT member.role FROM public.family_members member JOIN public.users account ON account.id = member.user_id
          WHERE library_id = family_scope.owner() AND user_id = family_scope.actor() AND accepted AND account.state = 'active' AND NOT account.password_temporary);

      CREATE FUNCTION family_scope.album_permission(target uuid, require_grant boolean)
        RETURNS boolean LANGUAGE sql STABLE AS $$
          WITH RECURSIVE parents(id, parent_id) AS (
            SELECT folder.id, folder.parent_id FROM public.album_folders folder JOIN public.albums album
              ON album.owner_id = folder.owner_id AND album.folder_id = folder.id
              WHERE album.owner_id = family_scope.owner() AND album.id = target
            UNION
            SELECT folder.id, folder.parent_id FROM public.album_folders folder JOIN parents ON parents.parent_id = folder.id
              WHERE folder.owner_id = family_scope.owner()
          ), restrictions AS (
            SELECT access.members FROM public.family_folder_access access JOIN parents ON parents.id = access.folder_id
              WHERE access.owner_id = family_scope.owner()
            UNION ALL
            SELECT members FROM public.family_album_access WHERE owner_id = family_scope.owner() AND album_id = target
          )
          SELECT COALESCE(bool_and(family_scope.actor() = ANY(members)), NOT require_grant) FROM restrictions
        $$;
      CREATE OR REPLACE FUNCTION family_scope.album_allowed(target uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN family_scope.member_role() IS NOT NULL AND (
          family_scope.member_role() = 'administrator' OR family_scope.album_permission(target, true)
        );
      CREATE FUNCTION family_scope.folder_visible(target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
        WITH RECURSIVE descendants(id) AS (
          SELECT target
          UNION SELECT folder.id FROM public.album_folders folder JOIN descendants ON descendants.id = folder.parent_id
            WHERE folder.owner_id = family_scope.owner()
        ), parents(id, parent_id) AS (
          SELECT id, parent_id FROM public.album_folders WHERE owner_id = family_scope.owner() AND id = target
          UNION SELECT folder.id, folder.parent_id FROM public.album_folders folder JOIN parents ON parents.parent_id = folder.id
            WHERE folder.owner_id = family_scope.owner()
        )
        SELECT family_scope.member_role() = 'administrator'
          OR (SELECT COALESCE(bool_and(family_scope.actor() = ANY(access.members)), false)
              FROM public.family_folder_access access JOIN parents ON parents.id = access.folder_id
              WHERE access.owner_id = family_scope.owner())
          OR EXISTS (SELECT 1 FROM public.albums album JOIN descendants ON descendants.id = album.folder_id
              WHERE album.owner_id = family_scope.owner() AND family_scope.album_allowed(album.id)
              AND (album.rules->>'inAlbum' IS NULL OR family_scope.album_allowed((album.rules->>'inAlbum')::uuid))
              AND (album.rules->>'tag' IS NULL OR family_scope.tag_allowed((album.rules->>'tag')::uuid)))
      $$;

      CREATE OR REPLACE FUNCTION family_scope.media_allowed(target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT EXISTS (
          SELECT 1 FROM public.media item WHERE item.owner_id = family_scope.owner() AND item.id = target
            AND (
              (item.contribution_state = 'pending' AND item.submitted_by = family_scope.actor()
                AND family_scope.member_role() = 'collaborator' AND current_setting('photos.family_write', true) = 'on')
              OR (item.contribution_state = 'published' AND (
                family_scope.member_role() = 'administrator' OR (
                  family_scope.member_role() IN ('reader','collaborator') AND item.trashed_at IS NULL
                  AND NOT EXISTS (SELECT 1 FROM public.family_photo_access access WHERE access.owner_id = item.owner_id
                    AND access.media_id = item.id AND NOT (family_scope.actor() = ANY(access.members)))
                  AND EXISTS (SELECT 1 FROM public.album_media membership JOIN public.albums manual
                      ON manual.owner_id = membership.owner_id AND manual.id = membership.album_id AND manual.rules IS NULL
                    WHERE membership.owner_id = item.owner_id AND membership.media_id = item.id)
                  AND NOT EXISTS (SELECT 1 FROM public.album_media membership JOIN public.albums manual
                      ON manual.owner_id = membership.owner_id AND manual.id = membership.album_id AND manual.rules IS NULL
                    WHERE membership.owner_id = item.owner_id AND membership.media_id = item.id
                      AND NOT family_scope.album_permission(membership.album_id, false))
                  AND (EXISTS (SELECT 1 FROM public.family_photo_access access WHERE access.owner_id = item.owner_id
                    AND access.media_id = item.id AND family_scope.actor() = ANY(access.members))
                   OR EXISTS (SELECT 1 FROM public.album_media membership JOIN public.albums manual
                     ON manual.owner_id = membership.owner_id AND manual.id = membership.album_id AND manual.rules IS NULL
                     WHERE membership.owner_id = item.owner_id
                     AND membership.media_id = item.id AND family_scope.album_permission(membership.album_id, true)))
                )
              ))
            )
        )
      $$;

      CREATE OR REPLACE FUNCTION family_scope.tag_allowed(target uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN family_scope.member_role() = 'administrator' OR EXISTS (
          SELECT 1 FROM public.media_tag_memberships member WHERE member.owner_id = family_scope.owner()
            AND member.tag_id = target AND family_scope.media_allowed(member.media_id)
        );

      CREATE FUNCTION family_scope.submit_media() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.owner_id = family_scope.owner() AND family_scope.member_role() = 'collaborator' THEN
          NEW.contribution_state := 'pending';
          NEW.submitted_by := family_scope.actor();
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER photos_submit_media BEFORE INSERT ON public.media
        FOR EACH ROW EXECUTE FUNCTION family_scope.submit_media();

      CREATE OR REPLACE VIEW family_scope.media WITH (security_barrier = true) AS
        SELECT item.* FROM public.media item WHERE owner_id = family_scope.owner() AND (
          (contribution_state = 'published' AND family_scope.member_role() = 'administrator')
          OR (contribution_state = 'pending' AND submitted_by = family_scope.actor()
            AND family_scope.member_role() = 'collaborator' AND current_setting('photos.family_write', true) = 'on')
          OR family_scope.media_allowed(id)
        ) WITH LOCAL CHECK OPTION;
      CREATE OR REPLACE VIEW family_scope.album_folders WITH (security_barrier = true) AS
        SELECT item.* FROM public.album_folders item WHERE owner_id = family_scope.owner()
          AND family_scope.member_role() IS NOT NULL AND family_scope.folder_visible(id) WITH LOCAL CHECK OPTION;
      UPDATE processing_jobs job SET status = 'pending', attempts = 0, available_at = now(), lease_token = NULL, lease_until = NULL
        FROM media_objects original JOIN libraries library ON library.id = original.owner_id
        JOIN media item ON item.owner_id = original.owner_id AND item.sha256 = original.sha256
        WHERE job.media_id = item.id AND library.personal_owner IS NULL AND original.mime = 'video/mp4';

      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT (state, password_temporary, last_access, authorization_epoch), INSERT (state), UPDATE (state, password_temporary, last_access, authorization_epoch) ON users TO photos_app;
          GRANT SELECT, UPDATE ON family_registration TO photos_app;
          GRANT SELECT, INSERT ON family_admin_history TO photos_app;
          GRANT USAGE ON SEQUENCE family_admin_history_id_seq TO photos_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON family_folder_access TO photos_app;
        END IF;
      END $$;
    `);
  }
  async down() {
    throw new Error(
      'Recupera una copia coordinada anterior para revertir el control de acceso.',
    );
  }
}

import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FamilyAccountPermissions1760000023000
  implements MigrationInterface
{
  async up(query: QueryRunner) {
    await query.query(`
      -- Some development databases recorded the first 11.1 migration before this column was included.
      ALTER TABLE users ADD COLUMN IF NOT EXISTS authorization_epoch bigint NOT NULL DEFAULT 0;
      `);
    for (const kind of ['folder', 'album', 'photo']) {
      await query.query(`
        ALTER TABLE family_${kind}_access ALTER COLUMN members DROP NOT NULL,
          ADD COLUMN individual jsonb NOT NULL DEFAULT '{}';
      `);
    }
    await query.query(`
      CREATE FUNCTION family_scope.access_decision(members uuid[], individual jsonb)
      RETURNS boolean LANGUAGE sql STABLE
      RETURN COALESCE((individual->>family_scope.actor()::text)::boolean, family_scope.actor() = ANY(members));

      CREATE FUNCTION family_scope.folder_permission(target uuid)
      RETURNS boolean LANGUAGE sql STABLE AS $$
        WITH RECURSIVE parents(id,parent_id) AS (
          SELECT id,parent_id FROM public.album_folders WHERE owner_id = family_scope.owner() AND id = target
          UNION SELECT folder.id, folder.parent_id FROM public.album_folders folder JOIN parents ON parents.parent_id = folder.id
            WHERE folder.owner_id = family_scope.owner()
        )
        SELECT bool_and(family_scope.access_decision(access.members, access.individual))
        FROM public.family_folder_access access JOIN parents ON parents.id = access.folder_id
        WHERE access.owner_id = family_scope.owner()
      $$;

      CREATE OR REPLACE FUNCTION family_scope.album_permission(target uuid, require_grant boolean)
      RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT CASE WHEN folder.value IS FALSE OR direct.value IS FALSE THEN false
          ELSE COALESCE(folder.value, direct.value, NOT require_grant) END
        FROM public.albums album
        CROSS JOIN LATERAL (SELECT family_scope.folder_permission(album.folder_id) AS value) folder
        LEFT JOIN LATERAL (
          SELECT family_scope.access_decision(members, individual) AS value FROM public.family_album_access
          WHERE owner_id = album.owner_id AND album_id = album.id
        ) direct ON true
        WHERE album.owner_id = family_scope.owner() AND album.id = target
      $$;

      CREATE OR REPLACE FUNCTION family_scope.member_role() RETURNS text LANGUAGE sql STABLE
      RETURN (SELECT member.role FROM public.family_members member JOIN public.users account ON account.id = member.user_id
        WHERE library_id = family_scope.owner() AND user_id = family_scope.actor()
          AND accepted AND account.state = 'active' AND NOT account.password_temporary);

      CREATE OR REPLACE FUNCTION family_scope.folder_visible(target uuid)
      RETURNS boolean LANGUAGE sql STABLE AS $$
        WITH RECURSIVE descendants(id) AS (
          SELECT target
          UNION SELECT folder.id FROM public.album_folders folder JOIN descendants ON descendants.id = folder.parent_id
            WHERE folder.owner_id = family_scope.owner()
        )
        SELECT family_scope.member_role() = 'administrator' OR (
          family_scope.member_role() IS NOT NULL AND family_scope.folder_permission(target) IS DISTINCT FROM false
          AND (family_scope.folder_permission(target) IS TRUE OR EXISTS (
            SELECT 1 FROM public.album_folders folder JOIN descendants ON descendants.id = folder.id
            WHERE folder.owner_id = family_scope.owner() AND family_scope.folder_permission(folder.id) IS TRUE
          ) OR EXISTS (
            SELECT 1 FROM public.albums album JOIN descendants ON descendants.id = album.folder_id
            WHERE album.owner_id = family_scope.owner() AND family_scope.album_allowed(album.id)
              AND (album.rules->>'inAlbum' IS NULL OR family_scope.album_allowed((album.rules->>'inAlbum')::uuid))
              AND (album.rules->>'tag' IS NULL OR family_scope.tag_allowed((album.rules->>'tag')::uuid))
          ))
        )
      $$;

      CREATE OR REPLACE FUNCTION family_scope.media_allowed(target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT EXISTS (
          SELECT 1 FROM public.media item
          LEFT JOIN public.family_photo_access photo ON photo.owner_id = item.owner_id AND photo.media_id = item.id
          WHERE item.owner_id = family_scope.owner() AND item.id = target AND (
            (item.contribution_state = 'pending' AND item.submitted_by = family_scope.actor()
              AND family_scope.member_role() = 'collaborator' AND current_setting('photos.family_write', true) = 'on')
            OR (item.contribution_state = 'published' AND (
              family_scope.member_role() = 'administrator' OR (
                family_scope.member_role() IN ('reader','collaborator') AND item.trashed_at IS NULL
                AND family_scope.access_decision(photo.members, photo.individual) IS DISTINCT FROM false
                AND EXISTS (SELECT 1 FROM public.album_media membership JOIN public.albums album
                  ON album.owner_id = membership.owner_id AND album.id = membership.album_id AND album.rules IS NULL
                  WHERE membership.owner_id = item.owner_id AND membership.media_id = item.id)
                AND NOT EXISTS (SELECT 1 FROM public.album_media membership JOIN public.albums album
                  ON album.owner_id = membership.owner_id AND album.id = membership.album_id AND album.rules IS NULL
                  WHERE membership.owner_id = item.owner_id AND membership.media_id = item.id
                    AND family_scope.album_permission(album.id, false) IS FALSE)
                AND (family_scope.access_decision(photo.members, photo.individual) IS TRUE OR EXISTS (
                  SELECT 1 FROM public.album_media membership JOIN public.albums album
                    ON album.owner_id = membership.owner_id AND album.id = membership.album_id AND album.rules IS NULL
                    WHERE membership.owner_id = item.owner_id AND membership.media_id = item.id
                      AND family_scope.album_permission(album.id, true) IS TRUE))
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
      CREATE OR REPLACE VIEW family_scope.album_folders WITH (security_barrier = true) AS
        SELECT item.* FROM public.album_folders item WHERE owner_id = family_scope.owner()
          AND family_scope.folder_visible(id) WITH LOCAL CHECK OPTION;

      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT (authorization_epoch), UPDATE (authorization_epoch) ON users TO photos_app;
        END IF;
      END $$;
    `);
  }
  async down() {
    throw new Error(
      'Recupera una copia coordinada anterior para revertir los permisos individuales.',
    );
  }
}

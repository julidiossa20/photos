import type { MigrationInterface, QueryRunner } from 'typeorm';

export class FamilyVisibilitySets1760000026000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE FUNCTION family_scope.authorized_folders() RETURNS TABLE(id uuid) LANGUAGE sql STABLE AS $folders$
        WITH RECURSIVE tree(id) AS (
          SELECT folder.id FROM public.family_root_permissions permission
            JOIN public.album_folders folder ON (folder.owner_id,folder.id) = (permission.owner_id,permission.folder_id)
          WHERE permission.owner_id = family_scope.owner() AND permission.user_id = family_scope.actor()
            AND folder.parent_id IS NULL
          UNION
          SELECT child.id FROM public.album_folders child JOIN tree ON child.parent_id = tree.id
          WHERE child.owner_id = family_scope.owner()
        ) SELECT tree.id FROM tree
      $folders$;

      CREATE OR REPLACE VIEW family_scope.media WITH (security_barrier = true) AS
        SELECT item.* FROM public.media item WHERE item.owner_id = family_scope.owner() AND (
          (item.contribution_state = 'published' AND (
            (SELECT family_scope.member_role()) = 'administrator' OR (
              (SELECT family_scope.member_role()) IS NOT NULL AND item.trashed_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM public.family_removals request WHERE request.owner_id = item.owner_id
                AND request.media_id = item.id AND request.user_id = family_scope.actor() AND request.hidden)
              AND item.id IN (
                WITH permitted AS MATERIALIZED (SELECT id FROM family_scope.authorized_folders())
                SELECT direct.media_id FROM public.family_folder_media direct JOIN permitted ON direct.folder_id = permitted.id
                  WHERE direct.owner_id = family_scope.owner()
                UNION ALL
                SELECT link.media_id FROM public.album_media link JOIN public.albums album
                  ON (album.owner_id,album.id) = (link.owner_id,link.album_id) AND album.rules IS NULL
                  JOIN permitted ON album.folder_id = permitted.id WHERE link.owner_id = family_scope.owner()
              )
            )
          )) OR (
            (SELECT family_scope.member_role()) IS NOT NULL AND current_setting('photos.family_intake', true) = 'on'
            AND item.submitted_by = family_scope.actor()
          )
        ) WITH LOCAL CHECK OPTION;

      CREATE OR REPLACE FUNCTION family_scope.media_allowed(target uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN EXISTS (SELECT 1 FROM family_scope.media
          WHERE id = target AND contribution_state = 'published');

      CREATE OR REPLACE VIEW family_scope.media_tag_memberships WITH (security_barrier = true) AS
        SELECT member.* FROM public.media_tag_memberships member WHERE member.owner_id = family_scope.owner()
          AND (SELECT family_scope.member_role()) IS NOT NULL
          AND member.media_id IN (SELECT id FROM family_scope.media WHERE contribution_state = 'published')
        WITH LOCAL CHECK OPTION;

      CREATE OR REPLACE VIEW family_scope.processing_jobs WITH (security_barrier = true) AS
        SELECT job.* FROM public.processing_jobs job WHERE job.owner_id = family_scope.owner()
          AND (SELECT family_scope.member_role()) IS NOT NULL
          AND job.media_id IN (SELECT id FROM family_scope.media WHERE contribution_state = 'published')
        WITH LOCAL CHECK OPTION;
    `);
  }

  async down() {
    throw new Error(
      'Recupera una copia coordinada para revertir las vistas familiares.',
    );
  }
}

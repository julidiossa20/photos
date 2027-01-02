import type { MigrationInterface, QueryRunner } from 'typeorm';

const ownedTables = [
  'media_objects',
  'import_jobs',
  'albums',
  'album_folders',
  'media_tags',
  'media_metadata_batches',
  'media_review_resume',
  'photo_groups',
];

export class FamilyLibrary1760000021000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE libraries (
        id uuid PRIMARY KEY,
        personal_owner uuid UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        CHECK (personal_owner IS NULL OR personal_owner = id)
      );
      CREATE UNIQUE INDEX libraries_single_family ON libraries ((true)) WHERE personal_owner IS NULL;
      INSERT INTO libraries SELECT id, id FROM users;
      INSERT INTO libraries (id) VALUES (gen_random_uuid());
      CREATE TABLE family_members (
        library_id uuid REFERENCES libraries(id) ON DELETE CASCADE,
        user_id uuid REFERENCES users(id) ON DELETE CASCADE,
        role text NOT NULL CHECK (role IN ('administrator','collaborator','reader')),
        accepted boolean NOT NULL DEFAULT false,
        PRIMARY KEY (library_id, user_id)
      );
      INSERT INTO family_members
        SELECT libraries.id, users.id, 'administrator', true FROM libraries, users
        WHERE libraries.personal_owner IS NULL AND users.role = 'ADMIN';
      CREATE FUNCTION photos_initialize_library() RETURNS trigger
        LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
      BEGIN
        INSERT INTO public.libraries (id, personal_owner) VALUES (NEW.id, NEW.id) ON CONFLICT DO NOTHING;
        IF NEW.role = 'ADMIN' THEN
          INSERT INTO public.family_members
            SELECT id, NEW.id, 'administrator', true FROM public.libraries WHERE personal_owner IS NULL
            AND NOT EXISTS (SELECT 1 FROM public.family_members WHERE role = 'administrator' AND accepted)
            ON CONFLICT (library_id, user_id) DO UPDATE SET role = 'administrator', accepted = true;
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER photos_initialize_library AFTER INSERT OR UPDATE OF role ON users
        FOR EACH ROW EXECUTE FUNCTION photos_initialize_library();
    `);
    for (const table of ownedTables)
      await query.query(`
        ALTER TABLE ${table} DROP CONSTRAINT ${table}_owner_id_fkey,
          ADD FOREIGN KEY (owner_id) REFERENCES libraries(id) ON DELETE CASCADE;
      `);
    await query.query(`
      ALTER TABLE media_sources ADD COLUMN imported_by uuid REFERENCES users(id) ON DELETE SET NULL;
      ALTER TABLE import_jobs ADD COLUMN imported_by uuid REFERENCES users(id) ON DELETE SET NULL;
      UPDATE media_sources SET imported_by = owner_id;
      UPDATE import_jobs SET imported_by = owner_id;
      CREATE TABLE family_photo_access (
        owner_id uuid, media_id uuid, members uuid[] NOT NULL,
        PRIMARY KEY (owner_id, media_id),
        FOREIGN KEY (owner_id, media_id) REFERENCES media(owner_id, id) ON DELETE CASCADE
      );
      CREATE TABLE family_album_access (
        owner_id uuid, album_id uuid, members uuid[] NOT NULL,
        PRIMARY KEY (owner_id, album_id),
        FOREIGN KEY (owner_id, album_id) REFERENCES albums(owner_id, id) ON DELETE CASCADE
      );
      CREATE SCHEMA family_scope;
      CREATE FUNCTION family_scope.owner() RETURNS uuid LANGUAGE sql STABLE
        RETURN nullif(current_setting('photos.family_owner', true), '')::uuid;
      CREATE FUNCTION family_scope.actor() RETURNS uuid LANGUAGE sql STABLE
        RETURN nullif(current_setting('photos.family_actor', true), '')::uuid;
      ALTER TABLE public.import_jobs ALTER COLUMN imported_by SET DEFAULT family_scope.actor();
      ALTER TABLE public.media_metadata_batches ADD COLUMN actor_id uuid DEFAULT family_scope.actor();
      CREATE FUNCTION family_scope.member_role() RETURNS text LANGUAGE sql STABLE
        RETURN (SELECT role FROM public.family_members
          WHERE library_id = family_scope.owner() AND user_id = family_scope.actor() AND accepted);
      CREATE FUNCTION family_scope.album_allowed(target uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN family_scope.member_role() IS NOT NULL AND (
          family_scope.member_role() = 'administrator' OR NOT EXISTS (
            SELECT 1 FROM public.family_album_access restriction
            WHERE restriction.owner_id = family_scope.owner() AND restriction.album_id = target
              AND NOT (family_scope.actor() = ANY(restriction.members))
          )
        );
      CREATE FUNCTION family_scope.album_writable(target uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN family_scope.member_role() = 'administrator' OR NOT EXISTS (
          SELECT 1 FROM public.family_album_access restriction
          WHERE restriction.owner_id = family_scope.owner() AND restriction.album_id = target
        );
      CREATE FUNCTION family_scope.media_allowed(target uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN family_scope.member_role() IS NOT NULL AND (
          family_scope.member_role() = 'administrator' OR (
            NOT EXISTS (SELECT 1 FROM public.media WHERE owner_id = family_scope.owner()
              AND id = target AND trashed_at IS NOT NULL)
            AND NOT EXISTS (SELECT 1 FROM public.family_photo_access restriction
              WHERE restriction.owner_id = family_scope.owner() AND restriction.media_id = target
                AND NOT (family_scope.actor() = ANY(restriction.members)))
            AND NOT EXISTS (
              SELECT 1 FROM public.album_media membership
              JOIN public.family_album_access restriction USING (owner_id, album_id)
              WHERE membership.owner_id = family_scope.owner() AND membership.media_id = target
                AND NOT (family_scope.actor() = ANY(restriction.members))
            )
          )
        );
      CREATE FUNCTION family_scope.group_allowed(target uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN family_scope.member_role() IS NOT NULL AND (
          family_scope.member_role() = 'administrator' OR NOT EXISTS (
            SELECT 1 FROM public.photo_group_members member
            WHERE member.owner_id = family_scope.owner() AND member.group_id = target
              AND NOT family_scope.media_allowed(member.media_id)
          )
        );
      CREATE FUNCTION family_scope.job_allowed(target uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN family_scope.member_role() = 'administrator' OR EXISTS (
          SELECT 1 FROM public.import_jobs job WHERE job.owner_id = family_scope.owner()
            AND job.id = target AND job.imported_by = family_scope.actor()
            AND family_scope.member_role() IN ('collaborator','administrator')
        );
      CREATE FUNCTION family_scope.tag_allowed(target uuid) RETURNS boolean LANGUAGE sql STABLE
        RETURN family_scope.member_role() = 'administrator' OR NOT EXISTS (
          SELECT 1 FROM public.media_tag_memberships member WHERE member.owner_id = family_scope.owner()
            AND member.tag_id = target AND NOT family_scope.media_allowed(member.media_id)
        ) OR EXISTS (
          SELECT 1 FROM public.media_tag_memberships member WHERE member.owner_id = family_scope.owner()
            AND member.tag_id = target AND family_scope.media_allowed(member.media_id)
        );
    `);
    const views = {
      media:
        "family_scope.media_allowed(id) AND (trashed_at IS NULL OR family_scope.member_role() = 'administrator')",
      albums:
        "family_scope.album_allowed(id) AND (rules->>'inAlbum' IS NULL OR family_scope.album_allowed((rules->>'inAlbum')::uuid)) AND (rules->>'tag' IS NULL OR family_scope.tag_allowed((rules->>'tag')::uuid)) AND (current_setting('photos.family_write', true) <> 'on' OR family_scope.album_writable(id))",
      album_media:
        "family_scope.album_allowed(album_id) AND family_scope.media_allowed(media_id) AND (current_setting('photos.family_write', true) <> 'on' OR family_scope.album_writable(album_id))",
      media_objects: 'true',
      album_folders: 'true',
      media_tags: 'family_scope.tag_allowed(id)',
      media_tag_memberships:
        'family_scope.media_allowed(media_id) AND family_scope.tag_allowed(tag_id)',
      media_metadata_history: 'family_scope.media_allowed(media_id)',
      media_metadata_batches: 'actor_id = family_scope.actor()',
      media_review_resume: 'family_scope.media_allowed(media_id)',
      processing_jobs: 'family_scope.media_allowed(media_id)',
      media_sources: 'family_scope.media_allowed(media_id)',
      photo_groups: 'family_scope.group_allowed(id)',
      photo_group_members:
        'family_scope.group_allowed(group_id) AND family_scope.media_allowed(media_id)',
      import_jobs:
        "family_scope.member_role() = 'administrator' OR (imported_by = family_scope.actor() AND family_scope.member_role() = 'collaborator')",
      import_entries:
        'family_scope.job_allowed(job_id) AND (media_id IS NULL OR family_scope.media_allowed(media_id))',
    };
    for (const [table, predicate] of Object.entries(views))
      await query.query(`
        CREATE VIEW family_scope.${table} WITH (security_barrier = true) AS
        SELECT item.* FROM public.${table} item WHERE owner_id = family_scope.owner()
          AND family_scope.member_role() IS NOT NULL AND (${predicate})
        WITH LOCAL CHECK OPTION;
      `);
    await query.query(`
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT, UPDATE ON libraries TO photos_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON family_members, family_photo_access, family_album_access TO photos_app;
          GRANT USAGE ON SCHEMA family_scope TO photos_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA family_scope TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down() {
    throw new Error(
      'Recupera una copia anterior coordinada para revertir el modelo de bibliotecas.',
    );
  }
}

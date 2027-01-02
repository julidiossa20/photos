import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Baseline1760000050000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
SET LOCAL check_function_bodies = false;

CREATE SCHEMA family_scope;

CREATE SCHEMA home;

CREATE FUNCTION family_scope.actor() RETURNS uuid
    LANGUAGE sql STABLE
    RETURN (NULLIF(current_setting('photos.family_actor'::text, true), ''::text))::uuid;

CREATE FUNCTION family_scope.owner() RETURNS uuid
    LANGUAGE sql STABLE
    RETURN (NULLIF(current_setting('photos.family_owner'::text, true), ''::text))::uuid;

CREATE FUNCTION family_scope.root(target uuid) RETURNS uuid
    LANGUAGE sql STABLE
    AS $$
        WITH RECURSIVE tree(id,parent_id) AS (
          SELECT id,parent_id FROM public.album_folders WHERE owner_id = family_scope.owner() AND id = target
          UNION SELECT folder.id,folder.parent_id FROM public.album_folders folder JOIN tree ON tree.parent_id = folder.id
            WHERE folder.owner_id = family_scope.owner()
        ) SELECT id FROM tree WHERE parent_id IS NULL
      $$;

CREATE TABLE public.family_root_permissions (
    owner_id uuid NOT NULL,
    folder_id uuid NOT NULL,
    user_id uuid NOT NULL,
    level text NOT NULL,
    CONSTRAINT family_root_permissions_level_check CHECK ((level = ANY (ARRAY['view'::text, 'organize'::text])))
);

CREATE FUNCTION family_scope.folder_level(target uuid) RETURNS text
    LANGUAGE sql STABLE
    RETURN (SELECT family_root_permissions.level FROM public.family_root_permissions WHERE ((family_root_permissions.owner_id = family_scope.owner()) AND (family_root_permissions.folder_id = family_scope.root(folder_level.target)) AND (family_root_permissions.user_id = family_scope.actor())));

CREATE TABLE public.albums (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    name character varying(120) NOT NULL,
    description text,
    cover_id uuid,
    folder_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    rules jsonb,
    CONSTRAINT albums_smart_rules CHECK (((rules IS NULL) OR ((jsonb_typeof(rules) = 'object'::text) AND (rules <> '{}'::jsonb) AND (cover_id IS NULL))))
);

CREATE FUNCTION family_scope.album_permission(target uuid, require_grant boolean) RETURNS boolean
    LANGUAGE sql STABLE
    RETURN COALESCE((SELECT (family_scope.folder_level(albums.folder_id) IS NOT NULL) FROM public.albums WHERE ((albums.owner_id = family_scope.owner()) AND (albums.id = album_permission.target))), false);

CREATE TABLE public.family_members (
    library_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role text NOT NULL,
    accepted boolean DEFAULT false NOT NULL,
    CONSTRAINT family_members_role_check CHECK ((role = ANY (ARRAY['administrator'::text, 'collaborator'::text, 'reader'::text]))),
    CONSTRAINT family_members_role_check1 CHECK ((role = ANY (ARRAY['administrator'::text, 'reader'::text])))
);

CREATE TABLE public.users (
    id uuid NOT NULL,
    email character varying(254) NOT NULL,
    name character varying(80) NOT NULL,
    password_hash text NOT NULL,
    role character varying(5) DEFAULT 'USER'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    state text DEFAULT 'active'::text NOT NULL,
    password_temporary boolean DEFAULT false NOT NULL,
    last_access timestamp with time zone,
    authorization_epoch bigint DEFAULT 0 NOT NULL,
    CONSTRAINT users_role_check CHECK (((role)::text = ANY ((ARRAY['USER'::character varying, 'ADMIN'::character varying])::text[]))),
    CONSTRAINT users_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'active'::text, 'rejected'::text, 'suspended'::text])))
);

CREATE FUNCTION family_scope.member_role() RETURNS text
    LANGUAGE sql STABLE
    RETURN (SELECT CASE WHEN ((member.role = 'administrator'::text) AND (current_setting('photos.family_admin'::text, true) = 'on'::text)) THEN 'administrator'::text ELSE 'reader'::text END AS "case" FROM (public.family_members member JOIN public.users account ON ((account.id = member.user_id))) WHERE ((member.library_id = family_scope.owner()) AND (member.user_id = family_scope.actor()) AND member.accepted AND (account.state = 'active'::text) AND (NOT account.password_temporary)));

CREATE FUNCTION family_scope.album_allowed(target uuid) RETURNS boolean
    LANGUAGE sql STABLE
    RETURN ((family_scope.member_role() IS NOT NULL) AND ((family_scope.member_role() = 'administrator'::text) OR family_scope.album_permission(target, true)));

CREATE FUNCTION family_scope.album_writable(target uuid) RETURNS boolean
    LANGUAGE sql STABLE
    RETURN ((family_scope.member_role() = 'administrator'::text) OR COALESCE((SELECT (family_scope.folder_level(albums.folder_id) = 'organize'::text) FROM public.albums WHERE ((albums.owner_id = family_scope.owner()) AND (albums.id = album_writable.target))), false));

CREATE FUNCTION family_scope.authorized_folders() RETURNS TABLE(id uuid)
    LANGUAGE sql STABLE
    AS $$
        WITH RECURSIVE tree(id) AS (
          SELECT folder.id FROM public.family_root_permissions permission
            JOIN public.album_folders folder ON (folder.owner_id,folder.id) = (permission.owner_id,permission.folder_id)
          WHERE permission.owner_id = family_scope.owner() AND permission.user_id = family_scope.actor()
            AND folder.parent_id IS NULL
          UNION
          SELECT child.id FROM public.album_folders child JOIN tree ON child.parent_id = tree.id
          WHERE child.owner_id = family_scope.owner()
        ) SELECT tree.id FROM tree
      $$;

CREATE FUNCTION family_scope.folder_visible(target uuid) RETURNS boolean
    LANGUAGE sql STABLE
    RETURN ((family_scope.member_role() = 'administrator'::text) OR ((family_scope.member_role() IS NOT NULL) AND (family_scope.folder_level(target) IS NOT NULL)));

CREATE TABLE public.album_media (
    owner_id uuid NOT NULL,
    album_id uuid NOT NULL,
    media_id uuid NOT NULL
);

CREATE TABLE public.family_folder_media (
    owner_id uuid NOT NULL,
    folder_id uuid NOT NULL,
    media_id uuid NOT NULL
);

CREATE TABLE public.family_removals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id uuid NOT NULL,
    media_id uuid NOT NULL,
    user_id uuid NOT NULL,
    title text NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    references_at_request uuid[] NOT NULL,
    state text DEFAULT 'pending'::text NOT NULL,
    hidden boolean DEFAULT true NOT NULL,
    decided_at timestamp with time zone,
    decided_by uuid,
    removed_folders uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    removed_albums uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    CONSTRAINT family_removals_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'rejected'::text, 'resolved'::text])))
);

CREATE TABLE public.media (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    sha256 character(64) NOT NULL,
    sort_at timestamp with time zone NOT NULL,
    metadata jsonb NOT NULL,
    snapshot_pending boolean DEFAULT true NOT NULL,
    favorite boolean DEFAULT false NOT NULL,
    trashed_at timestamp with time zone,
    metadata_revision integer DEFAULT 0 NOT NULL,
    review_state text DEFAULT 'pending'::text NOT NULL,
    review_revision integer DEFAULT 0 NOT NULL,
    reviewed_at timestamp with time zone,
    contribution_state text DEFAULT 'published'::text NOT NULL,
    submitted_by uuid,
    CONSTRAINT media_contribution_state_check CHECK ((contribution_state = ANY (ARRAY['pending'::text, 'published'::text, 'rejected'::text]))),
    CONSTRAINT media_review_date_check CHECK (((review_state = 'reviewed'::text) = (reviewed_at IS NOT NULL))),
    CONSTRAINT media_review_revision_check CHECK ((review_revision >= 0)),
    CONSTRAINT media_review_state_check CHECK ((review_state = ANY (ARRAY['pending'::text, 'reviewed'::text, 'deferred'::text])))
);

CREATE VIEW family_scope.media WITH (security_barrier='true') AS
 SELECT id,
    owner_id,
    sha256,
    sort_at,
    metadata,
    snapshot_pending,
    favorite,
    trashed_at,
    metadata_revision,
    review_state,
    review_revision,
    reviewed_at,
    contribution_state,
    submitted_by
   FROM public.media item
  WHERE ((owner_id = family_scope.owner()) AND (((contribution_state = 'published'::text) AND ((( SELECT family_scope.member_role() AS member_role) = 'administrator'::text) OR ((( SELECT family_scope.member_role() AS member_role) IS NOT NULL) AND (trashed_at IS NULL) AND (NOT (EXISTS ( SELECT 1
           FROM public.family_removals request
          WHERE ((request.owner_id = item.owner_id) AND (request.media_id = item.id) AND (request.user_id = family_scope.actor()) AND request.hidden)))) AND (id IN ( WITH permitted AS MATERIALIZED (
                 SELECT authorized_folders.id
                   FROM family_scope.authorized_folders() authorized_folders(id)
                )
         SELECT direct.media_id
           FROM (public.family_folder_media direct
             JOIN permitted ON ((direct.folder_id = permitted.id)))
          WHERE (direct.owner_id = family_scope.owner())
        UNION ALL
         SELECT link.media_id
           FROM ((public.album_media link
             JOIN public.albums album ON ((((album.owner_id = link.owner_id) AND (album.id = link.album_id)) AND (album.rules IS NULL))))
             JOIN permitted ON ((album.folder_id = permitted.id)))
          WHERE (link.owner_id = family_scope.owner())))))) OR ((( SELECT family_scope.member_role() AS member_role) IS NOT NULL) AND (current_setting('photos.family_intake'::text, true) = 'on'::text) AND (submitted_by = family_scope.actor()))))
  WITH LOCAL CHECK OPTION;

CREATE FUNCTION family_scope.media_allowed(target uuid) RETURNS boolean
    LANGUAGE sql STABLE
    RETURN (EXISTS (SELECT 1 FROM family_scope.media WHERE ((media.id = media_allowed.target) AND (media.contribution_state = 'published'::text))));

CREATE TABLE public.photo_group_members (
    owner_id uuid NOT NULL,
    group_id uuid NOT NULL,
    media_id uuid NOT NULL
);

CREATE FUNCTION family_scope.group_allowed(target uuid) RETURNS boolean
    LANGUAGE sql STABLE
    RETURN ((family_scope.member_role() IS NOT NULL) AND ((family_scope.member_role() = 'administrator'::text) OR (NOT (EXISTS (SELECT 1 FROM public.photo_group_members member WHERE ((member.owner_id = family_scope.owner()) AND (member.group_id = group_allowed.target) AND (NOT family_scope.media_allowed(member.media_id))))))));

CREATE TABLE public.import_jobs (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    fingerprint character(64),
    status text NOT NULL,
    summary jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    web_source jsonb,
    web_worker_pid integer,
    cancel_requested boolean DEFAULT false NOT NULL,
    preparation_expires_at timestamp with time zone,
    preparation_received_at timestamp with time zone,
    imported_by uuid DEFAULT family_scope.actor(),
    CONSTRAINT import_jobs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'cancelled'::text, 'finished'::text, 'failed'::text])))
);

CREATE FUNCTION family_scope.job_allowed(target uuid) RETURNS boolean
    LANGUAGE sql STABLE
    RETURN ((family_scope.member_role() = 'administrator'::text) AND (EXISTS (SELECT 1 FROM public.import_jobs WHERE ((import_jobs.owner_id = family_scope.owner()) AND (import_jobs.id = job_allowed.target)))));

CREATE FUNCTION family_scope.media_in_root(target uuid, root_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    RETURN ((EXISTS (SELECT 1 FROM public.family_folder_media link WHERE ((link.owner_id = family_scope.owner()) AND (link.media_id = media_in_root.target) AND (family_scope.root(link.folder_id) = media_in_root.root_id)))) OR (EXISTS (SELECT 1 FROM (public.album_media link JOIN public.albums album ON (((album.owner_id = link.owner_id) AND (album.id = link.album_id) AND (album.rules IS NULL)))) WHERE ((link.owner_id = family_scope.owner()) AND (link.media_id = media_in_root.target) AND (family_scope.root(album.folder_id) = media_in_root.root_id)))));

CREATE FUNCTION family_scope.submit_media() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        IF NEW.owner_id = family_scope.owner() AND current_setting('photos.family_intake', true) = 'on' AND family_scope.member_role() <> 'administrator' THEN
          NEW.contribution_state := 'pending';
          NEW.submitted_by := family_scope.actor();
        END IF;
        RETURN NEW;
      END $$;

CREATE TABLE public.media_tag_memberships (
    owner_id uuid NOT NULL,
    media_id uuid NOT NULL,
    tag_id uuid NOT NULL
);

CREATE FUNCTION family_scope.tag_allowed(target uuid) RETURNS boolean
    LANGUAGE sql STABLE
    RETURN ((family_scope.member_role() = 'administrator'::text) OR (EXISTS (SELECT 1 FROM public.media_tag_memberships member WHERE ((member.owner_id = family_scope.owner()) AND (member.tag_id = tag_allowed.target) AND family_scope.media_allowed(member.media_id)))));

CREATE FUNCTION public.photos_capture_key(document jsonb) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    RETURN rtrim(COALESCE(((document -> 'partialCapture'::text) ->> 'value'::text), ((document -> 'capturedAt'::text) ->> 'localTime'::text), ((document -> 'capturedAt'::text) ->> 'instant'::text), ''::text), 'Z'::text);

CREATE FUNCTION public.photos_initialize_library() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
      BEGIN
        IF NEW.role = 'ADMIN' THEN
          INSERT INTO public.family_members
            SELECT id, NEW.id, 'administrator', true FROM public.libraries WHERE personal_owner IS NULL
            ON CONFLICT (library_id, user_id) DO UPDATE SET role = 'administrator', accepted = true;
        END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.photos_require_photo_folder() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        IF NEW.folder_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.album_folders WHERE owner_id=NEW.owner_id AND id=NEW.folder_id AND application='photos'
        ) THEN RAISE EXCEPTION 'Invalid photo folder' USING ERRCODE='23514'; END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.queue_similarity() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
 BEGIN
 IF NEW.status='ready' AND NEW.photo_hash IS NOT NULL THEN
 INSERT INTO public.similarity_queue VALUES(NEW.media_id) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
 END $$;

CREATE TABLE public.album_folders (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    parent_id uuid,
    name character varying(120) NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    application text DEFAULT 'photos'::text NOT NULL,
    CONSTRAINT album_folders_application_check CHECK ((application = ANY (ARRAY['photos'::text, 'documents'::text]))),
    CONSTRAINT album_folders_check CHECK ((id <> parent_id))
);

CREATE VIEW family_scope.album_folders WITH (security_barrier='true') AS
 SELECT id,
    owner_id,
    parent_id,
    name,
    description,
    created_at,
    updated_at,
    application
   FROM public.album_folders item
  WHERE ((owner_id = family_scope.owner()) AND (application = 'photos'::text) AND family_scope.folder_visible(id))
  WITH LOCAL CHECK OPTION;

CREATE VIEW family_scope.album_media WITH (security_barrier='true') AS
 SELECT owner_id,
    album_id,
    media_id
   FROM public.album_media item
  WHERE ((owner_id = family_scope.owner()) AND (family_scope.member_role() IS NOT NULL) AND (family_scope.album_allowed(album_id) AND family_scope.media_allowed(media_id) AND ((current_setting('photos.family_write'::text, true) <> 'on'::text) OR family_scope.album_writable(album_id))))
  WITH LOCAL CHECK OPTION;

CREATE VIEW family_scope.albums WITH (security_barrier='true') AS
 SELECT id,
    owner_id,
    name,
    description,
    cover_id,
    folder_id,
    created_at,
    updated_at,
    rules
   FROM public.albums item
  WHERE ((owner_id = family_scope.owner()) AND (family_scope.member_role() IS NOT NULL) AND (family_scope.album_allowed(id) AND (((rules ->> 'inAlbum'::text) IS NULL) OR family_scope.album_allowed(((rules ->> 'inAlbum'::text))::uuid)) AND (((rules ->> 'tag'::text) IS NULL) OR family_scope.tag_allowed(((rules ->> 'tag'::text))::uuid)) AND ((current_setting('photos.family_write'::text, true) <> 'on'::text) OR family_scope.album_writable(id))))
  WITH LOCAL CHECK OPTION;

CREATE TABLE public.document_folder_retirements (
    folder_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    root_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    retired_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE VIEW family_scope.document_folders WITH (security_barrier='true') AS
 SELECT id,
    owner_id,
    parent_id,
    name,
    description,
    created_at,
    updated_at,
    application
   FROM public.album_folders item
  WHERE ((owner_id = family_scope.owner()) AND (application = 'documents'::text) AND family_scope.folder_visible(id) AND (NOT (EXISTS ( SELECT 1
           FROM public.document_folder_retirements retired
          WHERE (retired.folder_id = item.id)))));

CREATE TABLE public.document_removals (
    document_id uuid NOT NULL,
    user_id uuid NOT NULL,
    state text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT document_removals_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);

CREATE TABLE public.documents (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    sha256 character(64) NOT NULL,
    folder_id uuid NOT NULL,
    application text GENERATED ALWAYS AS ('documents'::text) STORED,
    submitted_by uuid NOT NULL,
    upload_id uuid NOT NULL,
    original_name character varying(255) NOT NULL,
    mime text NOT NULL,
    source_path character varying(1024),
    name character varying(255) NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    document_date date,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    state text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    trashed_at timestamp with time zone,
    CONSTRAINT documents_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'published'::text, 'rejected'::text])))
);

CREATE VIEW family_scope.documents WITH (security_barrier='true') AS
 SELECT id,
    owner_id,
    sha256,
    folder_id,
    application,
    submitted_by,
    upload_id,
    original_name,
    mime,
    source_path,
    name,
    description,
    document_date,
    tags,
    state,
    created_at,
    updated_at,
    archived_at,
    trashed_at
   FROM public.documents item
  WHERE ((owner_id = family_scope.owner()) AND (NOT (EXISTS ( SELECT 1
           FROM public.document_folder_retirements retired
          WHERE (retired.folder_id = item.folder_id)))) AND ((( SELECT family_scope.member_role() AS member_role) = 'administrator'::text) OR ((( SELECT family_scope.member_role() AS member_role) IS NOT NULL) AND (((state = 'published'::text) AND (trashed_at IS NULL) AND family_scope.folder_visible(folder_id) AND (NOT (EXISTS ( SELECT 1
           FROM public.document_removals request
          WHERE ((request.document_id = item.id) AND (request.user_id = family_scope.actor()) AND (request.state = 'pending'::text)))))) OR ((state = ANY (ARRAY['pending'::text, 'rejected'::text])) AND (submitted_by = family_scope.actor()))))));

CREATE VIEW family_scope.family_folder_media WITH (security_barrier='true') AS
 SELECT owner_id,
    folder_id,
    media_id
   FROM public.family_folder_media item
  WHERE ((owner_id = family_scope.owner()) AND family_scope.folder_visible(folder_id) AND family_scope.media_allowed(media_id));

CREATE TABLE public.import_entries (
    owner_id uuid NOT NULL,
    job_id uuid NOT NULL,
    part integer NOT NULL,
    source_path text NOT NULL,
    sidecar_key text,
    media_id uuid,
    status text NOT NULL,
    error_code text,
    entry_kind text DEFAULT 'media'::text NOT NULL,
    result text DEFAULT 'pending'::text NOT NULL,
    CONSTRAINT import_entries_entry_kind_check CHECK ((entry_kind = ANY (ARRAY['media'::text, 'auxiliary'::text, 'incompatible'::text, 'damaged'::text, 'cancelled'::text]))),
    CONSTRAINT import_entries_part_check CHECK ((part >= 0)),
    CONSTRAINT import_entries_result_check CHECK ((result = ANY (ARRAY['pending'::text, 'conserved'::text, 'verified'::text, 'auxiliary'::text, 'incompatible'::text, 'damaged'::text, 'cancelled'::text, 'failed'::text, 'metadata_conflict'::text]))),
    CONSTRAINT import_entries_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'finished'::text, 'failed'::text])))
);

CREATE VIEW family_scope.import_entries WITH (security_barrier='true') AS
 SELECT owner_id,
    job_id,
    part,
    source_path,
    sidecar_key,
    media_id,
    status,
    error_code,
    entry_kind,
    result
   FROM public.import_entries item
  WHERE ((owner_id = family_scope.owner()) AND (family_scope.member_role() IS NOT NULL) AND (family_scope.job_allowed(job_id) AND ((media_id IS NULL) OR family_scope.media_allowed(media_id))))
  WITH LOCAL CHECK OPTION;

CREATE VIEW family_scope.import_jobs WITH (security_barrier='true') AS
 SELECT id,
    owner_id,
    fingerprint,
    status,
    summary,
    updated_at,
    web_source,
    web_worker_pid,
    cancel_requested,
    preparation_expires_at,
    preparation_received_at,
    imported_by
   FROM public.import_jobs job
  WHERE ((owner_id = family_scope.owner()) AND (family_scope.member_role() = 'administrator'::text))
  WITH LOCAL CHECK OPTION;

CREATE TABLE public.media_metadata_batches (
    owner_id uuid NOT NULL,
    id uuid NOT NULL,
    fingerprint text NOT NULL,
    result jsonb NOT NULL,
    expires_at timestamp with time zone DEFAULT (now() + '7 days'::interval) NOT NULL,
    actor_id uuid DEFAULT family_scope.actor()
);

CREATE VIEW family_scope.media_metadata_batches WITH (security_barrier='true') AS
 SELECT owner_id,
    id,
    fingerprint,
    result,
    expires_at,
    actor_id
   FROM public.media_metadata_batches item
  WHERE ((owner_id = family_scope.owner()) AND (family_scope.member_role() IS NOT NULL) AND (actor_id = family_scope.actor()))
  WITH LOCAL CHECK OPTION;

CREATE TABLE public.media_metadata_history (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    media_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    operation_id uuid,
    changes jsonb NOT NULL,
    changed_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE VIEW family_scope.media_metadata_history WITH (security_barrier='true') AS
 SELECT id,
    owner_id,
    media_id,
    actor_id,
    operation_id,
    changes,
    changed_at
   FROM public.media_metadata_history item
  WHERE ((owner_id = family_scope.owner()) AND (family_scope.member_role() IS NOT NULL) AND family_scope.media_allowed(media_id))
  WITH LOCAL CHECK OPTION;

CREATE TABLE public.media_objects (
    owner_id uuid NOT NULL,
    sha256 character(64) NOT NULL,
    size_bytes bigint NOT NULL,
    mime text NOT NULL,
    CONSTRAINT media_objects_mime_check CHECK ((mime = ANY (ARRAY['image/jpeg'::text, 'image/png'::text, 'video/mp4'::text, 'application/pdf'::text, 'text/plain'::text, 'text/csv'::text, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'::text, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'::text, 'application/vnd.openxmlformats-officedocument.presentationml.presentation'::text, 'application/vnd.oasis.opendocument.text'::text, 'application/vnd.oasis.opendocument.spreadsheet'::text, 'application/vnd.oasis.opendocument.presentation'::text]))),
    CONSTRAINT media_objects_sha256_check CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT media_objects_size_bytes_check CHECK ((size_bytes > 0))
);

CREATE VIEW family_scope.media_objects WITH (security_barrier='true') AS
 SELECT owner_id,
    sha256,
    size_bytes,
    mime
   FROM public.media_objects item
  WHERE ((owner_id = family_scope.owner()) AND (family_scope.member_role() IS NOT NULL) AND true)
  WITH LOCAL CHECK OPTION;

CREATE TABLE public.media_review_resume (
    owner_id uuid NOT NULL,
    media_id uuid NOT NULL,
    imported_key text NOT NULL
);

CREATE VIEW family_scope.media_review_resume WITH (security_barrier='true') AS
 SELECT owner_id,
    media_id,
    imported_key
   FROM public.media_review_resume item
  WHERE ((owner_id = family_scope.owner()) AND (family_scope.member_role() IS NOT NULL) AND family_scope.media_allowed(media_id))
  WITH LOCAL CHECK OPTION;

CREATE TABLE public.media_sources (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    media_id uuid NOT NULL,
    source_key text NOT NULL,
    metadata jsonb NOT NULL,
    private_tags jsonb NOT NULL,
    imported_by uuid
);

CREATE VIEW family_scope.media_sources WITH (security_barrier='true') AS
 SELECT id,
    owner_id,
    media_id,
    source_key,
    metadata,
    private_tags,
    imported_by
   FROM public.media_sources item
  WHERE ((owner_id = family_scope.owner()) AND (family_scope.member_role() = 'administrator'::text))
  WITH LOCAL CHECK OPTION;

CREATE VIEW family_scope.media_tag_memberships WITH (security_barrier='true') AS
 SELECT owner_id,
    media_id,
    tag_id
   FROM public.media_tag_memberships member
  WHERE ((owner_id = family_scope.owner()) AND (( SELECT family_scope.member_role() AS member_role) IS NOT NULL) AND (media_id IN ( SELECT media.id
           FROM family_scope.media
          WHERE (media.contribution_state = 'published'::text))))
  WITH LOCAL CHECK OPTION;

CREATE TABLE public.media_tags (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    name character varying(80) NOT NULL,
    normalized_name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    revision integer DEFAULT 0 NOT NULL
);

CREATE VIEW family_scope.media_tags WITH (security_barrier='true') AS
 SELECT id,
    owner_id,
    name,
    normalized_name,
    created_at,
    updated_at,
    revision
   FROM public.media_tags item
  WHERE ((owner_id = family_scope.owner()) AND (family_scope.member_role() IS NOT NULL) AND family_scope.tag_allowed(id))
  WITH LOCAL CHECK OPTION;

CREATE VIEW family_scope.photo_group_members WITH (security_barrier='true') AS
 SELECT owner_id,
    group_id,
    media_id
   FROM public.photo_group_members item
  WHERE ((owner_id = family_scope.owner()) AND (family_scope.member_role() IS NOT NULL) AND (family_scope.group_allowed(group_id) AND family_scope.media_allowed(media_id)))
  WITH LOCAL CHECK OPTION;

CREATE TABLE public.photo_groups (
    owner_id uuid NOT NULL,
    id uuid NOT NULL,
    kind text NOT NULL,
    representative_id uuid,
    CONSTRAINT photo_groups_kind_check CHECK ((kind = ANY (ARRAY['similar'::text, 'burst'::text, 'versions'::text])))
);

CREATE VIEW family_scope.photo_groups WITH (security_barrier='true') AS
 SELECT owner_id,
    id,
    kind,
    representative_id
   FROM public.photo_groups item
  WHERE ((owner_id = family_scope.owner()) AND (family_scope.member_role() IS NOT NULL) AND family_scope.group_allowed(id))
  WITH LOCAL CHECK OPTION;

CREATE TABLE public.processing_jobs (
    media_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    available_at timestamp with time zone DEFAULT now() NOT NULL,
    lease_until timestamp with time zone,
    lease_token uuid,
    photo_hash bit(64),
    focus_score real,
    exposure_score real,
    analysis_after timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT processing_jobs_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'running'::text, 'ready'::text, 'failed'::text])))
);

CREATE VIEW family_scope.processing_jobs WITH (security_barrier='true') AS
 SELECT media_id,
    owner_id,
    status,
    attempts,
    available_at,
    lease_until,
    lease_token,
    photo_hash
   FROM public.processing_jobs job
  WHERE ((owner_id = family_scope.owner()) AND (( SELECT family_scope.member_role() AS member_role) IS NOT NULL) AND (media_id IN ( SELECT media.id
           FROM family_scope.media
          WHERE (media.contribution_state = 'published'::text))))
  WITH LOCAL CHECK OPTION;

CREATE TABLE home.accounts (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    name text NOT NULL,
    account_kind text NOT NULL,
    country text NOT NULL,
    currency character(3) NOT NULL,
    opening_balance bigint NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT accounts_account_kind_check CHECK ((account_kind = ANY (ARRAY['bank'::text, 'cash'::text, 'card'::text]))),
    CONSTRAINT accounts_country_check CHECK ((country = ANY (ARRAY['CO'::text, 'ES'::text, 'OTHER'::text]))),
    CONSTRAINT accounts_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text))
);

CREATE TABLE home.activity (
    id bigint NOT NULL,
    owner_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    effective_id uuid NOT NULL,
    entity text NOT NULL,
    resource_id uuid,
    operation text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE home.activity ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME home.activity_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE home.bills (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    series_id uuid NOT NULL,
    name text NOT NULL,
    category_id uuid,
    provider text NOT NULL,
    amount bigint NOT NULL,
    period text NOT NULL,
    issued date,
    due date NOT NULL,
    paid date,
    notes text NOT NULL,
    document_id uuid,
    recurrence integer,
    repeat_day integer,
    deleted_at timestamp with time zone,
    generated_from uuid,
    currency character(3) NOT NULL,
    country text NOT NULL,
    CONSTRAINT bills_amount_check CHECK ((amount > 0)),
    CONSTRAINT bills_country_check CHECK ((country = ANY (ARRAY['CO'::text, 'ES'::text, 'OTHER'::text]))),
    CONSTRAINT bills_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT bills_recurrence_check CHECK ((recurrence = ANY (ARRAY[1, 3, 12]))),
    CONSTRAINT bills_repeat_day_check CHECK (((repeat_day >= 1) AND (repeat_day <= 31)))
);

CREATE TABLE home.budgets (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    month date NOT NULL,
    category_id uuid NOT NULL,
    amount bigint NOT NULL,
    deleted_at timestamp with time zone,
    currency character(3) NOT NULL,
    country text NOT NULL,
    CONSTRAINT budgets_amount_check CHECK ((amount > 0)),
    CONSTRAINT budgets_country_check CHECK ((country = ANY (ARRAY['CO'::text, 'ES'::text, 'OTHER'::text]))),
    CONSTRAINT budgets_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT budgets_month_check CHECK ((EXTRACT(day FROM month) = (1)::numeric))
);

CREATE TABLE home.movements (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    kind text NOT NULL,
    day date NOT NULL,
    amount bigint NOT NULL,
    category_id uuid,
    description text NOT NULL,
    method text NOT NULL,
    notes text NOT NULL,
    document_id uuid,
    bill_id uuid,
    actor_id uuid NOT NULL,
    effective_id uuid NOT NULL,
    deleted_at timestamp with time zone,
    currency character(3) NOT NULL,
    country text NOT NULL,
    account_id uuid,
    debt_payment_id uuid,
    debt_principal bigint DEFAULT 0 NOT NULL,
    CONSTRAINT movements_amount_check CHECK ((amount > 0)),
    CONSTRAINT movements_check CHECK (((debt_principal >= 0) AND (debt_principal <= amount))),
    CONSTRAINT movements_country_check CHECK ((country = ANY (ARRAY['CO'::text, 'ES'::text, 'OTHER'::text]))),
    CONSTRAINT movements_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT movements_kind_check CHECK ((kind = ANY (ARRAY['income'::text, 'expense'::text])))
);

CREATE TABLE home.transfers (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    source_id uuid NOT NULL,
    destination_id uuid NOT NULL,
    day date NOT NULL,
    source_amount bigint NOT NULL,
    destination_amount bigint NOT NULL,
    rate numeric(24,12) NOT NULL,
    rate_day date NOT NULL,
    fee bigint NOT NULL,
    notes text NOT NULL,
    actor_id uuid NOT NULL,
    effective_id uuid NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT transfers_check CHECK ((source_id <> destination_id)),
    CONSTRAINT transfers_check1 CHECK ((rate_day <= day)),
    CONSTRAINT transfers_destination_amount_check CHECK ((destination_amount > 0)),
    CONSTRAINT transfers_fee_check CHECK ((fee >= 0)),
    CONSTRAINT transfers_rate_check CHECK ((rate > (0)::numeric)),
    CONSTRAINT transfers_source_amount_check CHECK ((source_amount > 0))
);

CREATE VIEW home.cashflow AS
 SELECT movements.owner_id,
    movements.id,
    movements.day,
    movements.kind,
    movements.currency,
    movements.country,
    (movements.amount - movements.debt_principal) AS amount,
    movements.category_id
   FROM home.movements
  WHERE ((movements.deleted_at IS NULL) AND (movements.amount > movements.debt_principal))
UNION ALL
 SELECT transfer.owner_id,
    transfer.id,
    transfer.day,
    'expense'::text AS kind,
    account.currency,
    account.country,
    transfer.fee AS amount,
    NULL::uuid AS category_id
   FROM (home.transfers transfer
     JOIN home.accounts account ON (((account.owner_id = transfer.owner_id) AND (account.id = transfer.source_id))))
  WHERE ((transfer.deleted_at IS NULL) AND (transfer.fee > 0));

CREATE TABLE home.categories (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    name text NOT NULL,
    deleted_at timestamp with time zone
);

CREATE TABLE home.contributions (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    goal_id uuid NOT NULL,
    amount bigint NOT NULL,
    day date NOT NULL,
    notes text NOT NULL,
    actor_id uuid NOT NULL,
    effective_id uuid NOT NULL,
    deleted_at timestamp with time zone,
    kind text DEFAULT 'deposit'::text NOT NULL,
    CONSTRAINT contributions_amount_check CHECK ((amount > 0)),
    CONSTRAINT contributions_kind_check CHECK ((kind = ANY (ARRAY['deposit'::text, 'withdrawal'::text])))
);

CREATE TABLE home.debt_payments (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    debt_id uuid NOT NULL,
    account_id uuid NOT NULL,
    day date NOT NULL,
    principal bigint NOT NULL,
    interest bigint NOT NULL,
    fee bigint NOT NULL,
    notes text NOT NULL,
    actor_id uuid NOT NULL,
    effective_id uuid NOT NULL,
    replaces_id uuid,
    deleted_at timestamp with time zone,
    CONSTRAINT debt_payments_check CHECK (((principal > 0) OR (interest > 0) OR (fee > 0))),
    CONSTRAINT debt_payments_fee_check CHECK ((fee >= 0)),
    CONSTRAINT debt_payments_interest_check CHECK ((interest >= 0)),
    CONSTRAINT debt_payments_principal_check CHECK ((principal >= 0))
);

CREATE TABLE home.debts (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    name text NOT NULL,
    creditor text NOT NULL,
    country text NOT NULL,
    currency character(3) NOT NULL,
    principal bigint NOT NULL,
    installment bigint,
    due date,
    notes text NOT NULL,
    document_id uuid,
    deleted_at timestamp with time zone,
    CONSTRAINT debts_country_check CHECK ((country = ANY (ARRAY['CO'::text, 'ES'::text, 'OTHER'::text]))),
    CONSTRAINT debts_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT debts_installment_check CHECK ((installment > 0)),
    CONSTRAINT debts_principal_check CHECK ((principal > 0))
);

CREATE TABLE home.events (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    title text NOT NULL,
    day date NOT NULL,
    notes text NOT NULL,
    deleted_at timestamp with time zone
);

CREATE TABLE home.goals (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    name text NOT NULL,
    description text NOT NULL,
    target bigint NOT NULL,
    icon text DEFAULT 'favorite'::text NOT NULL,
    due date,
    status text NOT NULL,
    deleted_at timestamp with time zone,
    currency character(3) NOT NULL,
    country text NOT NULL,
    CONSTRAINT goals_country_check CHECK ((country = ANY (ARRAY['CO'::text, 'ES'::text, 'OTHER'::text]))),
    CONSTRAINT goals_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT goals_icon_check CHECK ((icon = ANY (ARRAY['favorite'::text, 'calendar'::text, 'folder'::text, 'tag'::text]))),
    CONSTRAINT goals_status_check CHECK ((status = ANY (ARRAY['active'::text, 'complete'::text, 'paused'::text]))),
    CONSTRAINT goals_target_check CHECK ((target > 0))
);

CREATE TABLE home.meals (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    title text NOT NULL,
    day date NOT NULL,
    slot text NOT NULL,
    recipe_id uuid,
    servings integer NOT NULL,
    notes text NOT NULL,
    favorite boolean NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT meals_servings_check CHECK ((servings > 0)),
    CONSTRAINT meals_slot_check CHECK ((slot = ANY (ARRAY['breakfast'::text, 'lunch'::text, 'dinner'::text, 'other'::text])))
);

CREATE TABLE home.recipe_images (
    owner_id uuid NOT NULL,
    recipe_id uuid NOT NULL,
    image text,
    CONSTRAINT recipe_images_image_check CHECK (((image ~~ '/9j/%'::text) AND (length(image) <= 349528)))
);

CREATE TABLE home.recipes (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    name text NOT NULL,
    description text NOT NULL,
    servings integer NOT NULL,
    minutes integer,
    category text,
    tags text[] NOT NULL,
    steps text NOT NULL,
    notes text NOT NULL,
    ingredients jsonb NOT NULL,
    picture_id uuid,
    favorite boolean NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT recipes_ingredients_check CHECK ((jsonb_typeof(ingredients) = 'array'::text)),
    CONSTRAINT recipes_servings_check CHECK ((servings > 0))
);

CREATE TABLE home.settings (
    owner_id uuid NOT NULL,
    currency character(3) DEFAULT 'COP'::bpchar NOT NULL,
    CONSTRAINT settings_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text))
);

CREATE TABLE home.shopping_items (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    list_id uuid NOT NULL,
    name text NOT NULL,
    quantity numeric(14,3),
    unit text NOT NULL,
    category text NOT NULL,
    bought boolean NOT NULL,
    deleted_at timestamp with time zone,
    generation_key text
);

CREATE TABLE home.shopping_lists (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    name text NOT NULL,
    deleted_at timestamp with time zone
);

CREATE TABLE public.account_audit (
    id bigint NOT NULL,
    user_id uuid NOT NULL,
    action text NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    actor_id uuid,
    CONSTRAINT account_audit_action_check CHECK ((action = ANY (ARRAY['password_reset'::text, 'session_revoked'::text, 'admin_granted'::text])))
);

ALTER TABLE public.account_audit ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.account_audit_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.account_bootstrap (
    singleton boolean NOT NULL,
    user_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT account_bootstrap_singleton_check CHECK (singleton)
);

CREATE TABLE public.application_access (
    user_id uuid NOT NULL,
    application text NOT NULL,
    enabled boolean NOT NULL,
    CONSTRAINT application_access_application_check CHECK ((application = ANY (ARRAY['photos'::text, 'documents'::text, 'home'::text])))
);

CREATE TABLE public.document_favorites (
    document_id uuid NOT NULL,
    user_id uuid NOT NULL
);

CREATE TABLE public.document_history (
    id bigint NOT NULL,
    document_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    effective_id uuid NOT NULL,
    action text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.document_history ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.document_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.document_processing (
    document_id uuid NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    page_count integer,
    content text DEFAULT ''::text NOT NULL,
    queued_at timestamp with time zone,
    ticket uuid,
    text_status text DEFAULT 'unknown'::text NOT NULL,
    total_pages integer,
    CONSTRAINT document_processing_check CHECK (((status = 'queued'::text) = ((ticket IS NOT NULL) AND (queued_at IS NOT NULL)))),
    CONSTRAINT document_processing_page_count_check CHECK (((page_count >= 1) AND (page_count <= 100))),
    CONSTRAINT document_processing_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'queued'::text, 'ready'::text, 'failed'::text]))),
    CONSTRAINT document_processing_text_status_check CHECK ((text_status = ANY (ARRAY['unknown'::text, 'complete'::text, 'partial'::text, 'unavailable'::text]))),
    CONSTRAINT document_processing_total_pages_check CHECK ((total_pages > 0))
);

CREATE TABLE public.family_admin_history (
    id bigint NOT NULL,
    library_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    target_id uuid,
    action text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.family_admin_history ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.family_admin_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.family_album_access (
    owner_id uuid NOT NULL,
    album_id uuid NOT NULL,
    members uuid[],
    individual jsonb DEFAULT '{}'::jsonb NOT NULL
);

CREATE TABLE public.family_contributions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id uuid NOT NULL,
    media_id uuid NOT NULL,
    user_id uuid NOT NULL,
    source_key text NOT NULL,
    title text NOT NULL,
    sha256 text NOT NULL,
    submitted_at timestamp with time zone DEFAULT now() NOT NULL,
    state text DEFAULT 'pending'::text NOT NULL,
    suggested_folders uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    approved_folders uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    approved_albums uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    decided_at timestamp with time zone,
    decided_by uuid,
    processing_status text,
    CONSTRAINT family_contributions_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'published'::text, 'rejected'::text])))
);

CREATE TABLE public.family_favorites (
    owner_id uuid NOT NULL,
    media_id uuid NOT NULL,
    user_id uuid NOT NULL
);

CREATE TABLE public.family_folder_access (
    owner_id uuid NOT NULL,
    folder_id uuid NOT NULL,
    members uuid[],
    individual jsonb DEFAULT '{}'::jsonb NOT NULL
);

CREATE TABLE public.family_photo_access (
    owner_id uuid NOT NULL,
    media_id uuid NOT NULL,
    members uuid[],
    individual jsonb DEFAULT '{}'::jsonb NOT NULL
);

CREATE TABLE public.family_registration (
    singleton boolean NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    media_mib integer,
    document_mib integer,
    folder_mib integer,
    CONSTRAINT family_registration_document_mib_check CHECK (((document_mib >= 1) AND (document_mib <= 512))),
    CONSTRAINT family_registration_folder_mib_check CHECK (((folder_mib >= 1) AND (folder_mib <= 16384))),
    CONSTRAINT family_registration_media_mib_check CHECK (((media_mib >= 1) AND (media_mib <= 2048))),
    CONSTRAINT family_registration_singleton_check CHECK (singleton)
);

CREATE TABLE public.geocode_cache (
    provider text NOT NULL,
    point text NOT NULL,
    label jsonb,
    expires_at timestamp with time zone NOT NULL
);

CREATE TABLE public.libraries (
    id uuid NOT NULL,
    personal_owner uuid,
    CONSTRAINT libraries_check CHECK (((personal_owner IS NULL) OR (personal_owner = id)))
);

CREATE TABLE public.library_decisions (
    owner_id uuid NOT NULL,
    category text NOT NULL,
    signature text NOT NULL
);

CREATE TABLE public.login_attempt_budget (
    singleton boolean NOT NULL,
    window_start timestamp with time zone NOT NULL,
    attempts integer NOT NULL,
    CONSTRAINT login_attempt_budget_singleton_check CHECK (singleton)
);

CREATE TABLE public.login_attempts (
    identity character(64) NOT NULL,
    failures smallint DEFAULT 0 NOT NULL,
    allowed_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    lease_token uuid,
    lease_until timestamp with time zone
);

CREATE TABLE public.map_preferences (
    singleton boolean NOT NULL,
    tiles text NOT NULL,
    theme text NOT NULL,
    allow_tiles boolean NOT NULL,
    geocoder text NOT NULL,
    allow_geocoding boolean NOT NULL,
    automatic boolean NOT NULL,
    backfill boolean DEFAULT false NOT NULL,
    automatic_since timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    recognize_local boolean DEFAULT true NOT NULL,
    CONSTRAINT map_preferences_check CHECK (((NOT automatic) OR (allow_geocoding AND (geocoder = 'photon'::text)))),
    CONSTRAINT map_preferences_geocoder_check CHECK ((geocoder = ANY (ARRAY['none'::text, 'photon'::text]))),
    CONSTRAINT map_preferences_singleton_check CHECK (singleton),
    CONSTRAINT map_preferences_theme_check CHECK ((theme = ANY (ARRAY['system'::text, 'streets'::text, 'light'::text, 'dark'::text]))),
    CONSTRAINT map_preferences_tiles_check CHECK ((tiles = ANY (ARRAY['local'::text, 'openfreemap'::text])))
);

CREATE TABLE public.media_geocodes (
    owner_id uuid NOT NULL,
    media_id uuid NOT NULL,
    point text NOT NULL,
    status text NOT NULL,
    attempts smallint DEFAULT 0 NOT NULL,
    available_at timestamp with time zone DEFAULT now() NOT NULL,
    label jsonb,
    provider text DEFAULT 'photon'::text NOT NULL,
    CONSTRAINT media_geocodes_provider_check CHECK ((provider = ANY (ARRAY['photon'::text, 'natural-earth'::text]))),
    CONSTRAINT media_geocodes_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'resolved'::text, 'unavailable'::text, 'failed'::text])))
);

CREATE TABLE public.presentations (
    owner_id uuid NOT NULL,
    id uuid NOT NULL,
    config jsonb NOT NULL
);

CREATE TABLE public.refresh_tokens (
    hash character(64) NOT NULL,
    session_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    consumed_at timestamp with time zone
);

CREATE TABLE public.sessions (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    channel character varying(7) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    family_admin_mode boolean DEFAULT false NOT NULL,
    family_effective_user uuid,
    family_context_id uuid,
    CONSTRAINT family_session_context CHECK (((family_effective_user IS NULL) OR ((family_context_id IS NOT NULL) AND (family_effective_user <> user_id) AND (NOT family_admin_mode)))),
    CONSTRAINT sessions_channel_check CHECK (((channel)::text = ANY ((ARRAY['web'::character varying, 'android'::character varying])::text[])))
);

CREATE TABLE public.similarity_links (
    owner_id uuid NOT NULL,
    a uuid NOT NULL,
    b uuid NOT NULL,
    distance smallint NOT NULL
);

CREATE TABLE public.similarity_queue (
    media_id uuid NOT NULL
);

CREATE TABLE public.suggestion_reviews (
    owner_id uuid NOT NULL,
    media_id uuid NOT NULL,
    partner uuid NOT NULL
);

ALTER TABLE ONLY home.accounts
    ADD CONSTRAINT accounts_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.accounts
    ADD CONSTRAINT accounts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.activity
    ADD CONSTRAINT activity_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.bills
    ADD CONSTRAINT bills_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.bills
    ADD CONSTRAINT bills_owner_id_series_id_due_key UNIQUE (owner_id, series_id, due);

ALTER TABLE ONLY home.bills
    ADD CONSTRAINT bills_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.budgets
    ADD CONSTRAINT budgets_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.budgets
    ADD CONSTRAINT budgets_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.categories
    ADD CONSTRAINT categories_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.contributions
    ADD CONSTRAINT contributions_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.contributions
    ADD CONSTRAINT contributions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.debt_payments
    ADD CONSTRAINT debt_payments_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.debt_payments
    ADD CONSTRAINT debt_payments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.debt_payments
    ADD CONSTRAINT debt_payments_replaces_id_key UNIQUE (replaces_id);

ALTER TABLE ONLY home.debts
    ADD CONSTRAINT debts_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.debts
    ADD CONSTRAINT debts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.events
    ADD CONSTRAINT events_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.events
    ADD CONSTRAINT events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.goals
    ADD CONSTRAINT goals_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.goals
    ADD CONSTRAINT goals_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.meals
    ADD CONSTRAINT meals_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.meals
    ADD CONSTRAINT meals_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.movements
    ADD CONSTRAINT movements_debt_payment_id_key UNIQUE (debt_payment_id);

ALTER TABLE ONLY home.movements
    ADD CONSTRAINT movements_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.movements
    ADD CONSTRAINT movements_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.recipe_images
    ADD CONSTRAINT recipe_images_pkey PRIMARY KEY (owner_id, recipe_id);

ALTER TABLE ONLY home.recipes
    ADD CONSTRAINT recipes_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.recipes
    ADD CONSTRAINT recipes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.settings
    ADD CONSTRAINT settings_pkey PRIMARY KEY (owner_id);

ALTER TABLE ONLY home.shopping_items
    ADD CONSTRAINT shopping_items_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.shopping_items
    ADD CONSTRAINT shopping_items_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.shopping_lists
    ADD CONSTRAINT shopping_lists_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.shopping_lists
    ADD CONSTRAINT shopping_lists_pkey PRIMARY KEY (id);

ALTER TABLE ONLY home.transfers
    ADD CONSTRAINT transfers_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY home.transfers
    ADD CONSTRAINT transfers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.account_audit
    ADD CONSTRAINT account_audit_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.account_bootstrap
    ADD CONSTRAINT account_bootstrap_pkey PRIMARY KEY (singleton);

ALTER TABLE ONLY public.album_folders
    ADD CONSTRAINT album_folders_owner_id_id_application_key UNIQUE (owner_id, id, application);

ALTER TABLE ONLY public.album_folders
    ADD CONSTRAINT album_folders_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY public.album_folders
    ADD CONSTRAINT album_folders_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.album_media
    ADD CONSTRAINT album_media_pkey PRIMARY KEY (album_id, media_id);

ALTER TABLE ONLY public.albums
    ADD CONSTRAINT albums_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY public.albums
    ADD CONSTRAINT albums_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.application_access
    ADD CONSTRAINT application_access_pkey PRIMARY KEY (user_id, application);

ALTER TABLE ONLY public.document_favorites
    ADD CONSTRAINT document_favorites_pkey PRIMARY KEY (document_id, user_id);

ALTER TABLE ONLY public.document_folder_retirements
    ADD CONSTRAINT document_folder_retirements_pkey PRIMARY KEY (folder_id);

ALTER TABLE ONLY public.document_history
    ADD CONSTRAINT document_history_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.document_processing
    ADD CONSTRAINT document_processing_pkey PRIMARY KEY (document_id);

ALTER TABLE ONLY public.document_removals
    ADD CONSTRAINT document_removals_pkey PRIMARY KEY (document_id, user_id);

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_owner_id_submitted_by_upload_id_key UNIQUE (owner_id, submitted_by, upload_id);

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.family_admin_history
    ADD CONSTRAINT family_admin_history_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.family_album_access
    ADD CONSTRAINT family_album_access_pkey PRIMARY KEY (owner_id, album_id);

ALTER TABLE ONLY public.family_contributions
    ADD CONSTRAINT family_contributions_owner_id_user_id_source_key_key UNIQUE (owner_id, user_id, source_key);

ALTER TABLE ONLY public.family_contributions
    ADD CONSTRAINT family_contributions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.family_favorites
    ADD CONSTRAINT family_favorites_pkey PRIMARY KEY (owner_id, media_id, user_id);

ALTER TABLE ONLY public.family_folder_access
    ADD CONSTRAINT family_folder_access_pkey PRIMARY KEY (owner_id, folder_id);

ALTER TABLE ONLY public.family_folder_media
    ADD CONSTRAINT family_folder_media_pkey PRIMARY KEY (owner_id, folder_id, media_id);

ALTER TABLE ONLY public.family_members
    ADD CONSTRAINT family_members_pkey PRIMARY KEY (library_id, user_id);

ALTER TABLE ONLY public.family_photo_access
    ADD CONSTRAINT family_photo_access_pkey PRIMARY KEY (owner_id, media_id);

ALTER TABLE ONLY public.family_registration
    ADD CONSTRAINT family_registration_pkey PRIMARY KEY (singleton);

ALTER TABLE ONLY public.family_removals
    ADD CONSTRAINT family_removals_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.family_root_permissions
    ADD CONSTRAINT family_root_permissions_pkey PRIMARY KEY (owner_id, folder_id, user_id);

ALTER TABLE ONLY public.geocode_cache
    ADD CONSTRAINT geocode_cache_pkey PRIMARY KEY (provider, point);

ALTER TABLE ONLY public.import_entries
    ADD CONSTRAINT import_entries_pkey PRIMARY KEY (job_id, part, source_path);

ALTER TABLE ONLY public.import_jobs
    ADD CONSTRAINT import_jobs_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY public.import_jobs
    ADD CONSTRAINT import_jobs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.libraries
    ADD CONSTRAINT libraries_personal_owner_key UNIQUE (personal_owner);

ALTER TABLE ONLY public.libraries
    ADD CONSTRAINT libraries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.library_decisions
    ADD CONSTRAINT library_decisions_pkey PRIMARY KEY (owner_id, category, signature);

ALTER TABLE ONLY public.login_attempt_budget
    ADD CONSTRAINT login_attempt_budget_pkey PRIMARY KEY (singleton);

ALTER TABLE ONLY public.login_attempts
    ADD CONSTRAINT login_attempts_pkey PRIMARY KEY (identity);

ALTER TABLE ONLY public.map_preferences
    ADD CONSTRAINT map_preferences_pkey PRIMARY KEY (singleton);

ALTER TABLE ONLY public.media_geocodes
    ADD CONSTRAINT media_geocodes_pkey PRIMARY KEY (owner_id, media_id);

ALTER TABLE ONLY public.media_metadata_batches
    ADD CONSTRAINT media_metadata_batches_pkey PRIMARY KEY (owner_id, id);

ALTER TABLE ONLY public.media_metadata_history
    ADD CONSTRAINT media_metadata_history_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.media_objects
    ADD CONSTRAINT media_objects_pkey PRIMARY KEY (owner_id, sha256);

ALTER TABLE ONLY public.media
    ADD CONSTRAINT media_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY public.media
    ADD CONSTRAINT media_owner_id_sha256_key UNIQUE (owner_id, sha256);

ALTER TABLE ONLY public.media
    ADD CONSTRAINT media_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.media_review_resume
    ADD CONSTRAINT media_review_resume_pkey PRIMARY KEY (owner_id);

ALTER TABLE ONLY public.media_sources
    ADD CONSTRAINT media_sources_owner_id_source_key_key UNIQUE (owner_id, source_key);

ALTER TABLE ONLY public.media_sources
    ADD CONSTRAINT media_sources_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.media_tag_memberships
    ADD CONSTRAINT media_tag_memberships_pkey PRIMARY KEY (owner_id, media_id, tag_id);

ALTER TABLE ONLY public.media_tags
    ADD CONSTRAINT media_tags_owner_id_id_key UNIQUE (owner_id, id);

ALTER TABLE ONLY public.media_tags
    ADD CONSTRAINT media_tags_owner_id_normalized_name_key UNIQUE (owner_id, normalized_name);

ALTER TABLE ONLY public.media_tags
    ADD CONSTRAINT media_tags_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.photo_group_members
    ADD CONSTRAINT photo_group_members_pkey PRIMARY KEY (owner_id, media_id);

ALTER TABLE ONLY public.photo_groups
    ADD CONSTRAINT photo_groups_pkey PRIMARY KEY (owner_id, id);

ALTER TABLE ONLY public.presentations
    ADD CONSTRAINT presentations_pkey PRIMARY KEY (owner_id, id);

ALTER TABLE ONLY public.processing_jobs
    ADD CONSTRAINT processing_jobs_pkey PRIMARY KEY (media_id);

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_pkey PRIMARY KEY (hash);

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.similarity_links
    ADD CONSTRAINT similarity_links_pkey PRIMARY KEY (owner_id, a, b);

ALTER TABLE ONLY public.similarity_queue
    ADD CONSTRAINT similarity_queue_pkey PRIMARY KEY (media_id);

ALTER TABLE ONLY public.suggestion_reviews
    ADD CONSTRAINT suggestion_reviews_pkey PRIMARY KEY (owner_id, media_id, partner);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

CREATE INDEX home_account_movements ON home.movements USING btree (owner_id, account_id) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX home_active_payment ON home.movements USING btree (bill_id) WHERE ((bill_id IS NOT NULL) AND (deleted_at IS NULL));

CREATE INDEX home_bills_due ON home.bills USING btree (owner_id, due) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX home_budget_category ON home.budgets USING btree (owner_id, month, category_id, currency, country) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX home_categories_name ON home.categories USING btree (owner_id, lower(name)) WHERE (deleted_at IS NULL);

CREATE INDEX home_contributions_goal ON home.contributions USING btree (owner_id, goal_id) WHERE (deleted_at IS NULL);

CREATE INDEX home_debt_payments_active ON home.debt_payments USING btree (owner_id, debt_id) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX home_generated_items ON home.shopping_items USING btree (owner_id, list_id, generation_key) WHERE ((generation_key IS NOT NULL) AND (deleted_at IS NULL));

CREATE INDEX home_items_list ON home.shopping_items USING btree (owner_id, list_id) WHERE (deleted_at IS NULL);

CREATE INDEX home_meals_day ON home.meals USING btree (owner_id, day) WHERE (deleted_at IS NULL);

CREATE INDEX home_movements_day ON home.movements USING btree (owner_id, day) WHERE (deleted_at IS NULL);

CREATE INDEX home_transfer_destination ON home.transfers USING btree (owner_id, destination_id) WHERE (deleted_at IS NULL);

CREATE INDEX home_transfer_source ON home.transfers USING btree (owner_id, source_id) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX album_folders_name_idx ON public.album_folders USING btree (owner_id, application, parent_id, lower((name)::text)) NULLS NOT DISTINCT;

CREATE INDEX album_media_item_idx ON public.album_media USING btree (owner_id, media_id);

CREATE INDEX albums_location_idx ON public.albums USING btree (owner_id, folder_id, name, id);

CREATE INDEX albums_owner_idx ON public.albums USING btree (owner_id, name, id);

CREATE INDEX document_history_order ON public.document_history USING btree (document_id, id DESC);

CREATE INDEX document_retired_roots ON public.document_folder_retirements USING btree (owner_id, root_id);

CREATE INDEX documents_by_date ON public.documents USING btree (owner_id, created_at DESC, id DESC);

CREATE INDEX documents_by_folder ON public.documents USING btree (owner_id, folder_id, created_at DESC, id DESC);

CREATE INDEX documents_by_original ON public.documents USING btree (owner_id, sha256);

CREATE INDEX documents_content_search ON public.document_processing USING gin (to_tsvector('simple'::regconfig, content));

CREATE INDEX family_contributions_pending ON public.family_contributions USING btree (owner_id, media_id, id) WHERE (state = 'pending'::text);

CREATE INDEX family_contributions_user ON public.family_contributions USING btree (owner_id, user_id, id DESC);

CREATE INDEX family_folder_media_by_photo ON public.family_folder_media USING btree (owner_id, media_id, folder_id);

CREATE INDEX family_permissions_user ON public.family_root_permissions USING btree (owner_id, user_id, folder_id);

CREATE INDEX family_removal_hidden ON public.family_removals USING btree (owner_id, media_id, user_id) WHERE hidden;

CREATE UNIQUE INDEX family_removal_pending ON public.family_removals USING btree (owner_id, media_id, user_id) WHERE (state = 'pending'::text);

CREATE INDEX geocode_cache_expiration ON public.geocode_cache USING btree (expires_at);

CREATE INDEX import_jobs_owner_idx ON public.import_jobs USING btree (owner_id, updated_at DESC);

CREATE INDEX import_jobs_preparation_expiration_idx ON public.import_jobs USING btree (preparation_expires_at) WHERE (preparation_expires_at IS NOT NULL);

CREATE UNIQUE INDEX libraries_single_family ON public.libraries USING btree ((true)) WHERE (personal_owner IS NULL);

CREATE INDEX login_attempts_expiration ON public.login_attempts USING btree (expires_at);

CREATE INDEX media_capture_precision_idx ON public.media USING btree (owner_id, "left"(public.photos_capture_key(metadata), 7) COLLATE "C" DESC, public.photos_capture_key(metadata) COLLATE "C" DESC, (
CASE
    WHEN (metadata ? 'partialCapture'::text) THEN '-infinity'::timestamp with time zone
    ELSE sort_at
END) DESC, id DESC) WHERE ((trashed_at IS NULL) AND ((metadata ->> 'archived'::text) IS DISTINCT FROM 'true'::text));

CREATE INDEX media_family_pending ON public.media USING btree (owner_id, sort_at DESC, id) WHERE (contribution_state = 'pending'::text);

CREATE INDEX media_favorites_idx ON public.media USING btree (owner_id, sort_at DESC, id DESC) WHERE (favorite AND (trashed_at IS NULL));

CREATE INDEX media_geographic_window ON public.media USING btree (owner_id, ((((metadata -> 'location'::text) ->> 'longitude'::text))::double precision), ((((metadata -> 'location'::text) ->> 'latitude'::text))::double precision)) WHERE ((trashed_at IS NULL) AND (contribution_state = 'published'::text) AND ((metadata ->> 'archived'::text) IS DISTINCT FROM 'true'::text) AND (((metadata -> 'location'::text) ->> 'longitude'::text) IS NOT NULL));

CREATE INDEX media_metadata_batches_expiration_idx ON public.media_metadata_batches USING btree (owner_id, expires_at, id);

CREATE INDEX media_metadata_history_idx ON public.media_metadata_history USING btree (owner_id, media_id, changed_at DESC, id DESC);

CREATE INDEX media_owner_sort_idx ON public.media USING btree (owner_id, sort_at DESC, id DESC);

CREATE INDEX media_owner_timeline_idx ON public.media USING btree (owner_id, COALESCE("left"(COALESCE(((metadata -> 'capturedAt'::text) ->> 'localTime'::text), ((metadata -> 'capturedAt'::text) ->> 'instant'::text)), 7), ''::text) DESC, rtrim(COALESCE(((metadata -> 'capturedAt'::text) ->> 'localTime'::text), ((metadata -> 'capturedAt'::text) ->> 'instant'::text), ''::text), 'Z'::text) DESC, sort_at DESC, id DESC) WHERE ((trashed_at IS NULL) AND ((metadata ->> 'archived'::text) IS DISTINCT FROM 'true'::text));

CREATE INDEX media_pending_review_idx ON public.media USING btree (owner_id, COALESCE((metadata ->> 'importedAt'::text), ''::text) COLLATE "C" DESC, id DESC) WHERE ((review_state = 'pending'::text) AND (trashed_at IS NULL) AND ((metadata ->> 'archived'::text) IS DISTINCT FROM 'true'::text));

CREATE INDEX media_pending_snapshot_idx ON public.media USING btree (id) WHERE snapshot_pending;

CREATE INDEX media_search_idx ON public.media USING gin (to_tsvector('simple'::regconfig, ((((COALESCE((metadata ->> 'originalName'::text), ''::text) || ' '::text) || COALESCE((metadata ->> 'title'::text), ''::text)) || ' '::text) || COALESCE(((metadata -> 'description'::text) ->> 'text'::text), ''::text))));

CREATE INDEX media_sources_media_idx ON public.media_sources USING btree (owner_id, media_id);

CREATE INDEX media_tag_lookup_idx ON public.media_tag_memberships USING btree (owner_id, tag_id, media_id);

CREATE INDEX media_trash_idx ON public.media USING btree (owner_id, sort_at DESC, id DESC) WHERE (trashed_at IS NOT NULL);

CREATE INDEX photo_band_0 ON public.processing_jobs USING btree (owner_id, substr((photo_hash)::text, 1, 9)) WHERE (photo_hash IS NOT NULL);

CREATE INDEX photo_band_1 ON public.processing_jobs USING btree (owner_id, substr((photo_hash)::text, 10, 9)) WHERE (photo_hash IS NOT NULL);

CREATE INDEX photo_band_2 ON public.processing_jobs USING btree (owner_id, substr((photo_hash)::text, 19, 9)) WHERE (photo_hash IS NOT NULL);

CREATE INDEX photo_band_3 ON public.processing_jobs USING btree (owner_id, substr((photo_hash)::text, 28, 9)) WHERE (photo_hash IS NOT NULL);

CREATE INDEX photo_band_4 ON public.processing_jobs USING btree (owner_id, substr((photo_hash)::text, 37, 9)) WHERE (photo_hash IS NOT NULL);

CREATE INDEX photo_band_5 ON public.processing_jobs USING btree (owner_id, substr((photo_hash)::text, 46, 9)) WHERE (photo_hash IS NOT NULL);

CREATE INDEX photo_band_6 ON public.processing_jobs USING btree (owner_id, substr((photo_hash)::text, 55, 9)) WHERE (photo_hash IS NOT NULL);

CREATE INDEX photo_group_members_group_idx ON public.photo_group_members USING btree (owner_id, group_id);

CREATE UNIQUE INDEX presentations_normal ON public.presentations USING btree (owner_id) WHERE ((config ->> 'normal'::text) = 'true'::text);

CREATE INDEX processing_jobs_pending_idx ON public.processing_jobs USING btree (available_at, media_id) WHERE (status = ANY (ARRAY['pending'::text, 'running'::text]));

CREATE INDEX processing_quality_queue ON public.processing_jobs USING btree (analysis_after, media_id) WHERE ((status = 'ready'::text) AND (photo_hash IS NOT NULL) AND (focus_score IS NULL));

CREATE INDEX refresh_tokens_session_idx ON public.refresh_tokens USING btree (session_id);

CREATE INDEX sessions_expiry_idx ON public.sessions USING btree (expires_at);

CREATE INDEX sessions_user_idx ON public.sessions USING btree (user_id);

CREATE INDEX similarity_left ON public.similarity_links USING btree (a);

CREATE INDEX similarity_reverse ON public.similarity_links USING btree (owner_id, b);

CREATE INDEX similarity_right ON public.similarity_links USING btree (b);

CREATE UNIQUE INDEX users_single_admin_idx ON public.users USING btree (role) WHERE ((role)::text = 'ADMIN'::text);

CREATE TRIGGER albums_photo_folder BEFORE INSERT OR UPDATE OF folder_id, owner_id ON public.albums FOR EACH ROW EXECUTE FUNCTION public.photos_require_photo_folder();

CREATE TRIGGER media_photo_folder BEFORE INSERT OR UPDATE OF folder_id, owner_id ON public.family_folder_media FOR EACH ROW EXECUTE FUNCTION public.photos_require_photo_folder();

CREATE TRIGGER photos_initialize_library AFTER INSERT OR UPDATE OF role ON public.users FOR EACH ROW EXECUTE FUNCTION public.photos_initialize_library();

CREATE TRIGGER photos_submit_media BEFORE INSERT ON public.media FOR EACH ROW EXECUTE FUNCTION family_scope.submit_media();

CREATE TRIGGER ready_similarity AFTER INSERT OR UPDATE OF photo_hash, status ON public.processing_jobs FOR EACH ROW EXECUTE FUNCTION public.queue_similarity();

ALTER TABLE ONLY home.accounts
    ADD CONSTRAINT accounts_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.activity
    ADD CONSTRAINT activity_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.bills
    ADD CONSTRAINT bills_owner_id_category_id_fkey FOREIGN KEY (owner_id, category_id) REFERENCES home.categories(owner_id, id);

ALTER TABLE ONLY home.bills
    ADD CONSTRAINT bills_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.budgets
    ADD CONSTRAINT budgets_owner_id_category_id_fkey FOREIGN KEY (owner_id, category_id) REFERENCES home.categories(owner_id, id);

ALTER TABLE ONLY home.budgets
    ADD CONSTRAINT budgets_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.categories
    ADD CONSTRAINT categories_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.contributions
    ADD CONSTRAINT contributions_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.contributions
    ADD CONSTRAINT contributions_owner_id_goal_id_fkey FOREIGN KEY (owner_id, goal_id) REFERENCES home.goals(owner_id, id);

ALTER TABLE ONLY home.debt_payments
    ADD CONSTRAINT debt_payments_owner_id_account_id_fkey FOREIGN KEY (owner_id, account_id) REFERENCES home.accounts(owner_id, id);

ALTER TABLE ONLY home.debt_payments
    ADD CONSTRAINT debt_payments_owner_id_debt_id_fkey FOREIGN KEY (owner_id, debt_id) REFERENCES home.debts(owner_id, id);

ALTER TABLE ONLY home.debt_payments
    ADD CONSTRAINT debt_payments_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.debt_payments
    ADD CONSTRAINT debt_payments_owner_id_replaces_id_fkey FOREIGN KEY (owner_id, replaces_id) REFERENCES home.debt_payments(owner_id, id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY home.debts
    ADD CONSTRAINT debts_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.events
    ADD CONSTRAINT events_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.goals
    ADD CONSTRAINT goals_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.meals
    ADD CONSTRAINT meals_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.meals
    ADD CONSTRAINT meals_owner_id_recipe_id_fkey FOREIGN KEY (owner_id, recipe_id) REFERENCES home.recipes(owner_id, id);

ALTER TABLE ONLY home.movements
    ADD CONSTRAINT movements_owner_id_account_id_fkey FOREIGN KEY (owner_id, account_id) REFERENCES home.accounts(owner_id, id);

ALTER TABLE ONLY home.movements
    ADD CONSTRAINT movements_owner_id_bill_id_fkey FOREIGN KEY (owner_id, bill_id) REFERENCES home.bills(owner_id, id);

ALTER TABLE ONLY home.movements
    ADD CONSTRAINT movements_owner_id_category_id_fkey FOREIGN KEY (owner_id, category_id) REFERENCES home.categories(owner_id, id);

ALTER TABLE ONLY home.movements
    ADD CONSTRAINT movements_owner_id_debt_payment_id_fkey FOREIGN KEY (owner_id, debt_payment_id) REFERENCES home.debt_payments(owner_id, id);

ALTER TABLE ONLY home.movements
    ADD CONSTRAINT movements_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.recipe_images
    ADD CONSTRAINT recipe_images_owner_id_recipe_id_fkey FOREIGN KEY (owner_id, recipe_id) REFERENCES home.recipes(owner_id, id);

ALTER TABLE ONLY home.recipes
    ADD CONSTRAINT recipes_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.settings
    ADD CONSTRAINT settings_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.shopping_items
    ADD CONSTRAINT shopping_items_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.shopping_items
    ADD CONSTRAINT shopping_items_owner_id_list_id_fkey FOREIGN KEY (owner_id, list_id) REFERENCES home.shopping_lists(owner_id, id);

ALTER TABLE ONLY home.shopping_lists
    ADD CONSTRAINT shopping_lists_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.transfers
    ADD CONSTRAINT transfers_owner_id_destination_id_fkey FOREIGN KEY (owner_id, destination_id) REFERENCES home.accounts(owner_id, id);

ALTER TABLE ONLY home.transfers
    ADD CONSTRAINT transfers_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY home.transfers
    ADD CONSTRAINT transfers_owner_id_source_id_fkey FOREIGN KEY (owner_id, source_id) REFERENCES home.accounts(owner_id, id);

ALTER TABLE ONLY public.account_audit
    ADD CONSTRAINT account_audit_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.account_audit
    ADD CONSTRAINT account_audit_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.account_bootstrap
    ADD CONSTRAINT account_bootstrap_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.album_folders
    ADD CONSTRAINT album_folders_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.album_folders
    ADD CONSTRAINT album_folders_owner_id_parent_id_application_fkey FOREIGN KEY (owner_id, parent_id, application) REFERENCES public.album_folders(owner_id, id, application);

ALTER TABLE ONLY public.album_folders
    ADD CONSTRAINT album_folders_owner_id_parent_id_fkey FOREIGN KEY (owner_id, parent_id) REFERENCES public.album_folders(owner_id, id);

ALTER TABLE ONLY public.album_media
    ADD CONSTRAINT album_media_owner_id_album_id_fkey FOREIGN KEY (owner_id, album_id) REFERENCES public.albums(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.album_media
    ADD CONSTRAINT album_media_owner_id_media_id_fkey FOREIGN KEY (owner_id, media_id) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.albums
    ADD CONSTRAINT albums_owner_id_cover_id_fkey FOREIGN KEY (owner_id, cover_id) REFERENCES public.media(owner_id, id) ON DELETE SET NULL (cover_id);

ALTER TABLE ONLY public.albums
    ADD CONSTRAINT albums_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.albums
    ADD CONSTRAINT albums_owner_id_folder_id_fkey FOREIGN KEY (owner_id, folder_id) REFERENCES public.album_folders(owner_id, id);

ALTER TABLE ONLY public.application_access
    ADD CONSTRAINT application_access_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.document_favorites
    ADD CONSTRAINT document_favorites_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.document_favorites
    ADD CONSTRAINT document_favorites_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.document_folder_retirements
    ADD CONSTRAINT document_folder_retirements_owner_id_folder_id_fkey FOREIGN KEY (owner_id, folder_id) REFERENCES public.album_folders(owner_id, id);

ALTER TABLE ONLY public.document_folder_retirements
    ADD CONSTRAINT document_folder_retirements_owner_id_root_id_fkey FOREIGN KEY (owner_id, root_id) REFERENCES public.album_folders(owner_id, id);

ALTER TABLE ONLY public.document_history
    ADD CONSTRAINT document_history_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.document_processing
    ADD CONSTRAINT document_processing_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.document_removals
    ADD CONSTRAINT document_removals_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.document_removals
    ADD CONSTRAINT document_removals_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_owner_id_folder_id_application_fkey FOREIGN KEY (owner_id, folder_id, application) REFERENCES public.album_folders(owner_id, id, application);

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_owner_id_sha256_fkey FOREIGN KEY (owner_id, sha256) REFERENCES public.media_objects(owner_id, sha256) ON DELETE RESTRICT;

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_submitted_by_fkey FOREIGN KEY (submitted_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.family_admin_history
    ADD CONSTRAINT family_admin_history_library_id_fkey FOREIGN KEY (library_id) REFERENCES public.libraries(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.family_album_access
    ADD CONSTRAINT family_album_access_owner_id_album_id_fkey FOREIGN KEY (owner_id, album_id) REFERENCES public.albums(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.family_contributions
    ADD CONSTRAINT family_contributions_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY public.family_favorites
    ADD CONSTRAINT family_favorites_owner_id_media_id_fkey FOREIGN KEY (owner_id, media_id) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.family_favorites
    ADD CONSTRAINT family_favorites_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.family_folder_access
    ADD CONSTRAINT family_folder_access_owner_id_folder_id_fkey FOREIGN KEY (owner_id, folder_id) REFERENCES public.album_folders(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.family_folder_media
    ADD CONSTRAINT family_folder_media_owner_id_folder_id_fkey FOREIGN KEY (owner_id, folder_id) REFERENCES public.album_folders(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.family_folder_media
    ADD CONSTRAINT family_folder_media_owner_id_media_id_fkey FOREIGN KEY (owner_id, media_id) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.family_members
    ADD CONSTRAINT family_members_library_id_fkey FOREIGN KEY (library_id) REFERENCES public.libraries(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.family_members
    ADD CONSTRAINT family_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.family_photo_access
    ADD CONSTRAINT family_photo_access_owner_id_media_id_fkey FOREIGN KEY (owner_id, media_id) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.family_removals
    ADD CONSTRAINT family_removals_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id);

ALTER TABLE ONLY public.family_root_permissions
    ADD CONSTRAINT family_root_permissions_owner_id_folder_id_fkey FOREIGN KEY (owner_id, folder_id) REFERENCES public.album_folders(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.family_root_permissions
    ADD CONSTRAINT family_root_permissions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.import_entries
    ADD CONSTRAINT import_entries_owner_id_job_id_fkey FOREIGN KEY (owner_id, job_id) REFERENCES public.import_jobs(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.import_entries
    ADD CONSTRAINT import_entries_owner_id_media_id_fkey FOREIGN KEY (owner_id, media_id) REFERENCES public.media(owner_id, id) ON DELETE SET NULL (media_id);

ALTER TABLE ONLY public.import_jobs
    ADD CONSTRAINT import_jobs_imported_by_fkey FOREIGN KEY (imported_by) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.import_jobs
    ADD CONSTRAINT import_jobs_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.libraries
    ADD CONSTRAINT libraries_personal_owner_fkey FOREIGN KEY (personal_owner) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.library_decisions
    ADD CONSTRAINT library_decisions_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.media_geocodes
    ADD CONSTRAINT media_geocodes_owner_id_media_id_fkey FOREIGN KEY (owner_id, media_id) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.media_metadata_batches
    ADD CONSTRAINT media_metadata_batches_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.media_metadata_history
    ADD CONSTRAINT media_metadata_history_owner_id_media_id_fkey FOREIGN KEY (owner_id, media_id) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.media_objects
    ADD CONSTRAINT media_objects_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.media
    ADD CONSTRAINT media_owner_id_sha256_fkey FOREIGN KEY (owner_id, sha256) REFERENCES public.media_objects(owner_id, sha256) ON DELETE CASCADE;

ALTER TABLE ONLY public.media_review_resume
    ADD CONSTRAINT media_review_resume_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.media_sources
    ADD CONSTRAINT media_sources_imported_by_fkey FOREIGN KEY (imported_by) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.media_sources
    ADD CONSTRAINT media_sources_owner_id_media_id_fkey FOREIGN KEY (owner_id, media_id) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.media
    ADD CONSTRAINT media_submitted_by_fkey FOREIGN KEY (submitted_by) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.media_tag_memberships
    ADD CONSTRAINT media_tag_memberships_owner_id_media_id_fkey FOREIGN KEY (owner_id, media_id) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.media_tag_memberships
    ADD CONSTRAINT media_tag_memberships_owner_id_tag_id_fkey FOREIGN KEY (owner_id, tag_id) REFERENCES public.media_tags(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.media_tags
    ADD CONSTRAINT media_tags_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.photo_group_members
    ADD CONSTRAINT photo_group_members_owner_id_group_id_fkey FOREIGN KEY (owner_id, group_id) REFERENCES public.photo_groups(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.photo_group_members
    ADD CONSTRAINT photo_group_members_owner_id_media_id_fkey FOREIGN KEY (owner_id, media_id) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.photo_groups
    ADD CONSTRAINT photo_groups_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.photo_groups
    ADD CONSTRAINT photo_groups_owner_id_representative_id_fkey FOREIGN KEY (owner_id, representative_id) REFERENCES public.media(owner_id, id) ON DELETE SET NULL (representative_id);

ALTER TABLE ONLY public.presentations
    ADD CONSTRAINT presentations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.libraries(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.processing_jobs
    ADD CONSTRAINT processing_jobs_owner_id_media_id_fkey FOREIGN KEY (owner_id, media_id) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_family_effective_user_fkey FOREIGN KEY (family_effective_user) REFERENCES public.users(id);

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.similarity_links
    ADD CONSTRAINT similarity_links_owner_id_a_fkey FOREIGN KEY (owner_id, a) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.similarity_links
    ADD CONSTRAINT similarity_links_owner_id_b_fkey FOREIGN KEY (owner_id, b) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.similarity_queue
    ADD CONSTRAINT similarity_queue_media_id_fkey FOREIGN KEY (media_id) REFERENCES public.processing_jobs(media_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.suggestion_reviews
    ADD CONSTRAINT suggestion_reviews_owner_id_media_id_fkey FOREIGN KEY (owner_id, media_id) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.suggestion_reviews
    ADD CONSTRAINT suggestion_reviews_owner_id_partner_fkey FOREIGN KEY (owner_id, partner) REFERENCES public.media(owner_id, id) ON DELETE CASCADE;

INSERT INTO public.libraries (id) VALUES (gen_random_uuid());
INSERT INTO public.family_registration (singleton, enabled) VALUES (true, false);
INSERT INTO public.login_attempt_budget (singleton, window_start, attempts) VALUES (true, now(), 0);
INSERT INTO public.map_preferences (singleton, tiles, theme, allow_tiles, geocoder, allow_geocoding, automatic, backfill, automatic_since, updated_at, recognize_local)
VALUES (true, 'local', 'system', false, 'none', false, false, false, NULL, now(), true);

DO $permissions$
BEGIN
  IF to_regrole('photos_app') IS NOT NULL THEN
    GRANT USAGE ON SCHEMA family_scope TO photos_app;
    GRANT USAGE ON SCHEMA home TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.family_root_permissions TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.family_members TO photos_app;
    GRANT SELECT(state),INSERT(state),UPDATE(state) ON TABLE public.users TO photos_app;
    GRANT SELECT(password_temporary),UPDATE(password_temporary) ON TABLE public.users TO photos_app;
    GRANT SELECT(last_access),UPDATE(last_access) ON TABLE public.users TO photos_app;
    GRANT SELECT(authorization_epoch),UPDATE(authorization_epoch) ON TABLE public.users TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.family_folder_media TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.family_removals TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.media TO photos_app;
    GRANT SELECT,INSERT ON TABLE public.photo_group_members TO photos_app;
    GRANT SELECT,INSERT,DELETE ON TABLE public.media_tag_memberships TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.album_folders TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.album_folders TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.album_media TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.albums TO photos_app;
    GRANT SELECT,INSERT,DELETE ON TABLE public.document_folder_retirements TO photos_app;
    GRANT SELECT ON TABLE family_scope.document_folders TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE public.document_removals TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE public.documents TO photos_app;
    GRANT SELECT ON TABLE family_scope.documents TO photos_app;
    GRANT SELECT ON TABLE family_scope.family_folder_media TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.import_entries TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.import_jobs TO photos_app;
    GRANT SELECT,INSERT,DELETE ON TABLE public.media_metadata_batches TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.media_metadata_batches TO photos_app;
    GRANT SELECT,INSERT ON TABLE public.media_metadata_history TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.media_metadata_history TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.media_objects TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE public.media_review_resume TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.media_review_resume TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.media_sources TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.media_tag_memberships TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_tags TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.media_tags TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.photo_group_members TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.photo_groups TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.photo_groups TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE family_scope.processing_jobs TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.accounts TO photos_app;
    GRANT SELECT,INSERT ON TABLE home.activity TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.bills TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.budgets TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.movements TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.transfers TO photos_app;
    GRANT SELECT ON TABLE home.cashflow TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.categories TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.contributions TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.debt_payments TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.debts TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.events TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.goals TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.meals TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.recipe_images TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.recipes TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.settings TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.shopping_items TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE home.shopping_lists TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE public.application_access TO photos_app;
    GRANT SELECT,INSERT,DELETE ON TABLE public.document_favorites TO photos_app;
    GRANT SELECT,INSERT ON TABLE public.document_history TO photos_app;
    GRANT SELECT,INSERT,UPDATE ON TABLE public.document_processing TO photos_app;
    GRANT SELECT,INSERT ON TABLE public.family_admin_history TO photos_app;
    GRANT USAGE ON SEQUENCE public.family_admin_history_id_seq TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.family_contributions TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.family_favorites TO photos_app;
    GRANT SELECT,UPDATE ON TABLE public.family_registration TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.geocode_cache TO photos_app;
    GRANT SELECT,UPDATE ON TABLE public.libraries TO photos_app;
    GRANT SELECT,INSERT ON TABLE public.library_decisions TO photos_app;
    GRANT SELECT,UPDATE ON TABLE public.login_attempt_budget TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.login_attempts TO photos_app;
    GRANT SELECT,UPDATE ON TABLE public.map_preferences TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_geocodes TO photos_app;
    GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.presentations TO photos_app;
    GRANT SELECT(family_admin_mode),UPDATE(family_admin_mode) ON TABLE public.sessions TO photos_app;
    GRANT SELECT(family_effective_user),UPDATE(family_effective_user) ON TABLE public.sessions TO photos_app;
    GRANT SELECT(family_context_id),UPDATE(family_context_id) ON TABLE public.sessions TO photos_app;
    GRANT SELECT,INSERT,DELETE ON TABLE public.similarity_links TO photos_app;
    GRANT SELECT,INSERT,DELETE ON TABLE public.similarity_queue TO photos_app;
    GRANT UPDATE(media_id) ON TABLE public.similarity_queue TO photos_app;
    GRANT SELECT,INSERT ON TABLE public.suggestion_reviews TO photos_app;
  END IF;
END
$permissions$;
`);
  }

  async down() {
    throw new Error(
      'La base inicial solo se recupera mediante una copia verificada.',
    );
  }
}

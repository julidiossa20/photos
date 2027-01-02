BEGIN;

DO $database$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO photos_app', current_database());
END
$database$;

GRANT USAGE ON SCHEMA public, family_scope TO photos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.presentations TO photos_app;
GRANT SELECT, INSERT ON public.suggestion_reviews TO photos_app;
GRANT SELECT, INSERT, UPDATE ON public.users, public.sessions, public.refresh_tokens,
  public.media_objects, public.media, public.media_sources, public.import_jobs,
  public.import_entries, public.processing_jobs, public.albums, public.album_media,
  public.account_bootstrap TO photos_app;
GRANT DELETE ON public.media, public.albums, public.album_media TO photos_app;
GRANT INSERT ON public.account_audit TO photos_app;
GRANT SELECT, INSERT ON public.family_admin_history TO photos_app;
GRANT USAGE ON SEQUENCE public.account_audit_id_seq, public.family_admin_history_id_seq TO photos_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.album_folders, public.media_tags,
  public.photo_groups, public.login_attempts, public.media_geocodes, public.geocode_cache,
  public.family_members, public.family_root_permissions, public.family_favorites,
  public.family_contributions, public.family_removals, public.family_folder_media TO photos_app;
GRANT SELECT, INSERT, DELETE ON public.media_tag_memberships, public.media_metadata_batches TO photos_app;
GRANT SELECT, INSERT ON public.media_metadata_history, public.photo_group_members TO photos_app;
GRANT SELECT, INSERT, UPDATE ON public.media_review_resume TO photos_app;
GRANT SELECT, UPDATE ON public.libraries, public.family_registration,
  public.login_attempt_budget, public.map_preferences TO photos_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON family_scope.media, family_scope.albums,
  family_scope.album_media, family_scope.media_objects, family_scope.album_folders,
  family_scope.media_tags, family_scope.media_tag_memberships, family_scope.media_metadata_history,
  family_scope.media_metadata_batches, family_scope.media_review_resume, family_scope.processing_jobs,
  family_scope.media_sources, family_scope.photo_groups, family_scope.photo_group_members,
  family_scope.import_jobs, family_scope.import_entries TO photos_app;
GRANT SELECT ON family_scope.family_folder_media TO photos_app;
GRANT SELECT, INSERT, UPDATE ON public.documents, public.document_processing TO photos_app;
GRANT SELECT, INSERT, DELETE ON public.document_favorites TO photos_app;
GRANT SELECT, INSERT, UPDATE ON public.document_removals TO photos_app;
GRANT SELECT, INSERT ON public.document_history TO photos_app;
GRANT SELECT ON family_scope.documents, family_scope.document_folders TO photos_app;

GRANT SELECT, INSERT, UPDATE ON public.application_access TO photos_app;
GRANT USAGE ON SCHEMA home TO photos_app;
GRANT SELECT, INSERT, UPDATE ON home.settings,home.meals,home.recipes,home.shopping_lists,home.shopping_items,
  home.categories,home.movements,home.bills,home.budgets,home.goals,home.contributions,home.events TO photos_app;
GRANT SELECT, INSERT ON home.activity TO photos_app;
GRANT SELECT, INSERT, UPDATE ON home.accounts,home.transfers,home.debts,home.debt_payments TO photos_app;
GRANT SELECT ON home.cashflow TO photos_app;
GRANT SELECT, INSERT, UPDATE ON home.recipe_images TO photos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON home.receipt_links TO photos_app;
GRANT SELECT, INSERT, DELETE ON public.document_folder_retirements TO photos_app;
GRANT SELECT,INSERT,DELETE ON public.similarity_queue,public.similarity_links TO photos_app;
GRANT UPDATE (media_id) ON public.similarity_queue TO photos_app;
GRANT SELECT,INSERT ON public.library_decisions TO photos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.upload_sessions TO photos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.android_identity,
  public.android_build_pairings,
  public.android_build_runners, public.android_build_jobs TO photos_app;
COMMIT;

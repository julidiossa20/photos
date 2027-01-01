import type { DocumentOrganizeQueue } from '@photos/shared';
import { nameStem } from './schemas.js';

export const fields = `item.id, item.folder_id AS "folderId", item.name, item.original_name AS "originalName",
  item.description, item.tags, item.mime, object.size_bytes::integer AS size,
  item.document_date::text AS "documentDate", item.expires_on::text AS "expiresOn",
  item.created_at AS "createdAt", item.updated_at AS "updatedAt",
  item.state, job.status AS processing, job.page_count AS "pageCount",
  job.text_status AS "textStatus", job.total_pages AS "totalPages",
  item.archived_at IS NOT NULL AS archived, item.trashed_at IS NOT NULL AS trashed,
  item.source_path AS "sourcePath", item.organization, item.organized_at AS "organizedAt",
  item.import_batch_id AS "importBatchId",
  EXISTS (SELECT 1 FROM public.document_favorites favorite WHERE favorite.document_id=item.id
    AND favorite.user_id=family_scope.actor()) AS favorite,
  COALESCE(family_scope.member_role()='administrator'
    OR (item.state='published' AND family_scope.folder_level(item.folder_id)='organize'),false)
    AS "canOrganize"`;
export const catalog = `FROM family_scope.documents item
  JOIN public.media_objects object USING(owner_id,sha256)
  JOIN public.document_processing job ON job.document_id=item.id`;
/** Documents the current member may reorganize; the same rule as `canOrganize`. */
export const organizable = `item.state='published' AND COALESCE(family_scope.member_role()='administrator'
  OR family_scope.folder_level(item.folder_id)='organize',false)`;
const similar = `EXISTS (SELECT 1 FROM family_scope.documents other
  WHERE other.id<>item.id AND other.state='published' AND other.trashed_at IS NULL
  AND (other.sha256=item.sha256 OR ${nameStem('other.name')}=${nameStem('item.name')}))`;
/** Organization queues overlap on purpose; their counters must never be added up. */
export const queues: Record<DocumentOrganizeQueue, string> = {
  pending: "item.organization='pending'",
  unclassified:
    "item.organization<>'organized' AND cardinality(item.tags)=0 AND item.description=''",
  duplicates: similar,
  undated: 'item.document_date IS NULL',
  untagged: 'cardinality(item.tags)=0',
  organized: "item.organization='organized'",
  skipped: "item.organization='skipped'",
};

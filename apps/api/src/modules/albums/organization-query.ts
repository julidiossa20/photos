import type {
  FolderReference,
  OrganizationEntry,
  OrganizationPage,
  organizationQuerySchema,
} from '@photos/shared';
import type { DataSource, EntityManager } from 'typeorm';
import type { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { currentFamily } from '../family/scope.js';
import { albumStatistics } from './album-summary.js';

type Query = z.output<typeof organizationQuerySchema>;
export const pageSize = 40;
export const folderMissing = () =>
  new HttpError(404, 'FOLDER_NOT_FOUND', 'No se encontró la carpeta.');

export async function folderPaths(
  db: DataSource | EntityManager,
  owner: string,
  ids: string[],
) {
  if (!ids.length) return new Map<string, FolderReference[]>();
  const rows: { target: string; path: FolderReference[] }[] = await db.query(
    `WITH RECURSIVE lineage AS (
      SELECT id AS target, id, parent_id, name, 1 AS depth FROM album_folders
      WHERE owner_id = $1 AND id = ANY($2::uuid[])
      UNION ALL
      SELECT child.target, parent.id, parent.parent_id, parent.name, child.depth + 1
      FROM lineage child JOIN album_folders parent
        ON parent.owner_id = $1 AND parent.id = child.parent_id
      WHERE child.depth < 13
    )
    SELECT target, json_agg(json_build_object('id', id, 'name', name) ORDER BY depth DESC) AS path
    FROM lineage GROUP BY target`,
    [owner, ids],
  );
  return new Map(rows.map(({ target, path }) => [target, path]));
}

export async function listOrganization(
  db: DataSource,
  owner: string,
  query: Query,
): Promise<OrganizationPage> {
  const { folderId, q, sort, kind, offset, parentOnly } = query;
  const term = q || null;
  const scope =
    !term || parentOnly
      ? 'parent_id IS NOT DISTINCT FROM $2::uuid'
      : '($2::uuid IS NULL OR parent_id = $2)';
  const search = term
    ? "AND strpos(lower(concat_ws(' ', name, description)), lower($3)) > 0"
    : 'AND $3::text IS NULL';
  const sorts = {
    name: 'lower(item.name) ASC, item.id ASC',
    'name-desc': 'lower(item.name) DESC, item.id ASC',
    created: 'item.created_at DESC, item.id ASC',
    updated: 'item.updated_at DESC, item.id ASC',
  };
  const order = `item.kind DESC, ${sorts[sort]}`;
  // The ID stabilizes each page, but offsets can shift across requests when
  // another session changes the collection.
  const member = currentFamily()?.role === 'reader';
  const [rows, breadcrumbs, capabilities] = await Promise.all([
    db.query<Omit<OrganizationEntry, 'path'>[]>(
      `WITH page AS MATERIALIZED (
        SELECT * FROM (
          SELECT 'folder' AS kind, id, owner_id, name, description, parent_id,
            created_at, updated_at, NULL::uuid AS cover_id, false AS smart
          FROM album_folders WHERE owner_id = $1 AND ($4::text IS NULL OR $4 = 'folder')
          UNION ALL
          SELECT 'album', id, owner_id, name, description, folder_id,
            created_at, updated_at, cover_id, rules IS NOT NULL
          FROM albums WHERE owner_id = $1 AND ($4::text IS NULL OR $4 = 'album')
        ) item WHERE ${scope} ${search}
        ORDER BY ${order} OFFSET $5 LIMIT $6
      )
      SELECT item.id, item.kind, item.name, item.description, item.smart, item.parent_id AS "folderId",
        item.created_at AS "createdAt", item.updated_at AS "updatedAt",
        album_cover.id AS "coverId",
        ${member ? "COALESCE(family_scope.folder_level(item.parent_id) = 'organize',false) AND NOT item.smart" : 'true'} AS "canOrganize",
        CASE WHEN EXISTS (SELECT 1 FROM media photo WHERE photo.owner_id = item.owner_id AND photo.id = item.cover_id)
          THEN item.cover_id END AS "customCoverId",
        COALESCE(album_count.count, 0) AS count,
        CASE WHEN item.kind = 'folder' THEN (
          SELECT count(*)::integer FROM album_folders
          WHERE owner_id = $1 AND parent_id = item.id
        ) ELSE 0 END AS "folderCount",
        CASE WHEN item.kind = 'folder' THEN (
          SELECT count(*)::integer FROM albums WHERE owner_id = $1 AND folder_id = item.id
        ) ELSE 0 END AS "albumCount"
      FROM page item ${albumStatistics}
      ORDER BY ${order}`,
      [owner, folderId ?? null, term, kind ?? null, offset, pageSize + 1],
    ),
    folderId ? folderPaths(db, owner, [folderId]) : new Map(),
    member && folderId
      ? db.query(
          "SELECT family_scope.folder_level($1) = 'organize' AS organize",
          [folderId],
        )
      : [],
  ]);
  if (folderId && !breadcrumbs.has(folderId)) throw folderMissing();
  const page = rows.slice(0, pageSize);
  const ids = [
    ...new Set(page.flatMap((item) => (item.folderId ? [item.folderId] : []))),
  ];
  const paths =
    term && !parentOnly ? await folderPaths(db, owner, ids) : breadcrumbs;
  return {
    canOrganize: !member || capabilities[0]?.organize === true,
    breadcrumbs: folderId ? (breadcrumbs.get(folderId) ?? []) : [],
    items: page.map((item) => ({
      ...item,
      path: paths.get(item.folderId ?? '') ?? [],
    })),
    nextOffset:
      rows.length > pageSize && offset + pageSize <= 100000
        ? offset + pageSize
        : null,
  };
}

import { randomUUID } from 'node:crypto';
import {
  type DocumentFolder,
  type DocumentItem,
  formIssues,
} from '@photos/shared';
import type { EntityManager } from 'typeorm';
import type { z } from 'zod';

import { catalog, fields } from './catalog.js';
import type { DocumentsDependencies } from './types.js';
export function createDocumentServices({
  db,
  error,
  scope,
}: DocumentsDependencies) {
  const missing = () =>
    error(404, 'DOCUMENT_NOT_FOUND', 'No encontramos ese documento o carpeta.');
  const denied = () =>
    error(
      403,
      'DOCUMENT_ACCESS_DENIED',
      'Tu cuenta no tiene permiso para esta acción.',
    );
  const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
    const result = schema.safeParse(value);
    if (!result.success)
      throw error(
        400,
        'INVALID_INPUT',
        'Revisa los datos de la solicitud.',
        formIssues(result.error.issues),
      );
    return result.data;
  };
  const administrator = () => scope().role === 'administrator';
  const canReadBytes = (item: DocumentItem) =>
    !item.trashed &&
    (item.state === 'published' ||
      (administrator() && item.state === 'pending'));
  const requireAdmin = () => {
    if (!administrator()) throw denied();
  };

  async function folder(
    manager: Pick<EntityManager, 'query'>,
    id: string,
    write = false,
  ) {
    const [row]: (DocumentFolder & { root: string })[] = await manager.query(
      `SELECT id, parent_id AS "parentId", name, description, family_scope.root(id) AS root,
        COALESCE(family_scope.member_role()='administrator' OR family_scope.folder_level(id)='organize',false) AS "canOrganize"
        FROM family_scope.document_folders WHERE id=$1`,
      [id],
    );
    if (!row) throw missing();
    if (write && !row.canOrganize) throw denied();
    return row;
  }

  async function checkTree(
    manager: EntityManager,
    parent: string | null,
    moving?: string,
  ) {
    const [height] = await manager.query(
      `WITH RECURSIVE ancestors(id,parent_id,depth) AS (
        SELECT id,parent_id,1 FROM family_scope.document_folders WHERE id=$1
        UNION ALL SELECT item.id,item.parent_id,chain.depth+1
          FROM family_scope.document_folders item JOIN ancestors chain ON item.id=chain.parent_id
      ), branch(id,depth) AS (
        SELECT id,1 FROM family_scope.document_folders WHERE id=$2
        UNION ALL SELECT item.id,chain.depth+1 FROM family_scope.document_folders item JOIN branch chain ON item.parent_id=chain.id
      )
      SELECT COALESCE((SELECT max(depth) FROM ancestors),0)+COALESCE((SELECT max(depth) FROM branch),1) AS depth,
        EXISTS(SELECT 1 FROM ancestors WHERE id=$2) AS cycle`,
      [parent, moving ?? null],
    );
    if (height.cycle || height.depth > 12)
      throw error(
        409,
        'DOCUMENT_FOLDER_DEPTH',
        'El destino crea un ciclo o supera 12 niveles de carpetas.',
      );
  }

  async function insertFolder(
    manager: EntityManager,
    parent: string | null,
    label: string,
    details?: string,
  ) {
    await checkTree(manager, parent);
    const id = randomUUID();
    const rows: unknown[] = await manager.query(
      `INSERT INTO public.album_folders(id,owner_id,parent_id,application,name,description)
       VALUES ($1,$2,$3,'documents',$4,$5) ON CONFLICT DO NOTHING RETURNING id`,
      [id, scope().owner, parent, label, details ?? null],
    );
    if (!rows.length)
      throw error(
        409,
        'DOCUMENT_FOLDER_EXISTS',
        'Ya existe una carpeta con ese nombre.',
      );
    return id;
  }

  async function document(manager: Pick<EntityManager, 'query'>, id: string) {
    const [row]: (DocumentItem & { sha256: string; submittedBy: string })[] =
      await manager.query(
        `SELECT ${fields}, NULL AS snippet, item.sha256, item.submitted_by AS "submittedBy"
      ${catalog} WHERE item.id=$1`,
        [id],
      );
    if (!row) throw missing();
    return row;
  }

  async function record(manager: EntityManager, id: string, action: string) {
    const { actor, authenticated } = scope();
    await manager.query(
      'INSERT INTO public.document_history(document_id,actor_id,effective_id,action) VALUES($1,$2,$3,$4)',
      [id, authenticated, actor, action],
    );
  }

  return {
    db,
    error,
    scope,
    missing,
    denied,
    parse,
    administrator,
    canReadBytes,
    requireAdmin,
    folder,
    checkTree,
    insertFolder,
    document,
    record,
  };
}
export type DocumentServices = ReturnType<typeof createDocumentServices>;

import type { Router } from 'express';
import { z } from 'zod';

import { uuid, folderName, description } from './schemas.js';
import type { DocumentServices } from './service.js';
export function registerFolders(
  router: Router,
  {
    db,
    scope,
    error,
    parse,
    requireAdmin,
    folder,
    checkTree,
    insertFolder,
    missing,
  }: DocumentServices,
) {
  router.get('/folders', async (_req, res) => {
    res.json(
      await db.query(`SELECT id, parent_id AS "parentId", name, description,
        COALESCE(family_scope.member_role()='administrator' OR family_scope.folder_level(id)='organize',false) AS "canOrganize",
        (SELECT count(*)::int FROM family_scope.documents item WHERE item.folder_id=folder.id
          AND item.state='published' AND item.trashed_at IS NULL AND item.archived_at IS NULL AND item.annex_of IS NULL) AS "documentCount"
        FROM family_scope.document_folders folder ORDER BY lower(name),id`),
    );
  });
  const subtree = `WITH RECURSIVE tree AS (
    SELECT id FROM public.album_folders WHERE owner_id=$1 AND id=$2 AND application='documents'
    UNION ALL SELECT folder.id FROM public.album_folders folder JOIN tree ON folder.parent_id=tree.id
      WHERE folder.owner_id=$1 AND folder.application='documents'
  )`;
  router.get('/folders/retired', async (_req, res) => {
    requireAdmin();
    res.json(
      await db.query(
        `SELECT folder.id,folder.name, retired.retired_at AS "retiredAt"
      FROM public.document_folder_retirements retired JOIN public.album_folders folder ON folder.id=retired.folder_id
      WHERE retired.owner_id=$1 AND retired.root_id=retired.folder_id ORDER BY retired.retired_at DESC,folder.id`,
        [scope().owner],
      ),
    );
  });
  router.get('/folders/:id/impact', async (req, res) => {
    requireAdmin();
    const id = parse(uuid, req.params.id);
    await folder(db, id);
    const [impact] = await db.query(
      `${subtree} SELECT
      (SELECT count(*)::int - 1 FROM tree) AS folders,
      (SELECT count(*)::int FROM public.documents item JOIN tree ON item.folder_id=tree.id WHERE item.owner_id=$1) AS documents`,
      [scope().owner, id],
    );
    res.json(impact);
  });
  router.post('/folders/:id/retire', async (req, res) => {
    requireAdmin();
    const id = parse(uuid, req.params.id);
    const expected = parse(
      z.strictObject({
        folders: z.number().int().nonnegative(),
        documents: z.number().int().nonnegative(),
      }),
      req.body,
    );
    await db.transaction(async (manager) => {
      await folder(manager, id, true);
      const { owner, authenticated } = scope();
      const [impact] = await manager.query(
        `${subtree} SELECT (SELECT count(*)::int-1 FROM tree) AS folders,
        (SELECT count(*)::int FROM public.documents item JOIN tree ON tree.id=item.folder_id WHERE item.owner_id=$1) AS documents`,
        [owner, id],
      );
      if (
        impact.folders !== expected.folders ||
        impact.documents !== expected.documents
      )
        throw error(
          409,
          'DOCUMENT_FOLDER_CHANGED',
          'El contenido cambió. Vuelve a revisar la carpeta antes de retirarla.',
        );
      await manager.query(
        `${subtree} INSERT INTO public.document_folder_retirements(folder_id,owner_id,root_id,actor_id)
        SELECT id,$1,$2,$3 FROM tree ON CONFLICT(folder_id) DO NOTHING`,
        [owner, id, authenticated],
      );
    });
    res.sendStatus(204);
  });
  router.post('/folders/:id/restore', async (req, res) => {
    requireAdmin();
    const id = parse(uuid, req.params.id);
    await db.transaction(async (manager) => {
      const { owner } = scope();
      const [root] = await manager.query(
        `SELECT parent.root_id AS blocked
        FROM public.document_folder_retirements retired JOIN public.album_folders folder ON folder.id=retired.folder_id
        LEFT JOIN public.document_folder_retirements parent ON parent.folder_id=folder.parent_id
        WHERE retired.owner_id=$1 AND retired.root_id=$2 AND retired.folder_id=$2`,
        [owner, id],
      );
      if (!root) throw missing();
      if (root.blocked)
        throw error(
          409,
          'DOCUMENT_PARENT_RETIRED',
          'Restaura primero la carpeta superior.',
        );
      await manager.query(
        'DELETE FROM public.document_folder_retirements WHERE owner_id=$1 AND root_id=$2',
        [owner, id],
      );
    });
    res.sendStatus(204);
  });
  router.post('/folders', async (req, res) => {
    const input = parse(
      z.strictObject({
        name: folderName,
        parentId: uuid.nullable().optional(),
        description: description.optional(),
      }),
      req.body,
    );
    const id = await db.transaction(async (manager) => {
      if (input.parentId) await folder(manager, input.parentId, true);
      else requireAdmin();
      return insertFolder(
        manager,
        input.parentId ?? null,
        input.name,
        input.description,
      );
    });
    res.status(201).json({ id });
  });
  router.patch('/folders/:id', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const input = parse(
      z.strictObject({
        name: folderName.optional(),
        parentId: uuid.nullable().optional(),
        description: description.optional(),
      }),
      req.body,
    );
    await db.transaction(async (manager) => {
      const current = await folder(manager, id, true);
      const parent =
        input.parentId === undefined ? current.parentId : input.parentId;
      if (!current.parentId || !parent) requireAdmin();
      if (parent) {
        const destination = await folder(manager, parent, true);
        if (destination.root !== current.root) requireAdmin();
      }
      await checkTree(manager, parent, id);
      const label = input.name ?? current.name;
      const [duplicate] = await manager.query(
        `SELECT 1 FROM public.album_folders WHERE owner_id=$1 AND application='documents' AND id<>$2
        AND parent_id IS NOT DISTINCT FROM $3::uuid AND lower(name)=lower($4)`,
        [scope().owner, id, parent, label],
      );
      if (duplicate)
        throw error(
          409,
          'DOCUMENT_FOLDER_EXISTS',
          'Ya existe una carpeta con ese nombre.',
        );
      await manager.query(
        "UPDATE public.album_folders SET name=$1,parent_id=$2,description=$3,updated_at=now() WHERE id=$4 AND owner_id=$5 AND application='documents'",
        [
          label,
          parent,
          input.description ?? current.description,
          id,
          scope().owner,
        ],
      );
    });
    res.sendStatus(204);
  });
}

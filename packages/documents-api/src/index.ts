import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  type DocumentFolder,
  type DocumentItem,
  type FormIssue,
  formIssues,
} from '@photos/shared';
import { Router } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';

export { detectDocument, documentExtensions } from './formats.js';

type Scope = {
  owner: string;
  actor: string;
  authenticated: string;
  role: string;
};
type Staged = { sha256: string; size: number; mime: string };
export type DocumentsDependencies = {
  db: DataSource;
  scope(): Scope;
  error(
    status: number,
    code: string,
    message: string,
    issues?: FormIssue[],
  ): Error;
  maxBytes: number;
  quotaBytes?: number;
  stage<T>(
    scope: Scope,
    name: string,
    input: Readable,
    length: number,
    signal: AbortSignal,
    use: (file: Staged, publish: () => Promise<unknown>) => Promise<T>,
  ): Promise<T>;
  original(
    owner: string,
    sha256: string,
  ): Promise<{ stream: Readable; size: number }>;
  page(owner: string, document: string, page: number): Promise<Readable>;
};

const uuid = z.uuid();
const offset = z.coerce.number().int().min(0).max(1_000_000).default(0);
const name = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine(
    (value) => !/[\\/\p{Cc}]/u.test(value) && value !== '.' && value !== '..',
  );
const folderName = name.pipe(z.string().max(120));
const description = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => !value.includes('\0'));
const sourcePath = z
  .string()
  .max(1024)
  .refine((value) => {
    const segments = value.split('/');
    return (
      segments.length <= 12 &&
      segments.every((segment) => name.safeParse(segment).success)
    );
  });
const filters = z.strictObject({
  q: z.string().trim().max(120).optional(),
  folder: uuid.optional(),
  view: z
    .enum([
      'library',
      'recent',
      'favorites',
      'archive',
      'trash',
      'contributions',
      'review',
      'removals',
    ])
    .default('library'),
  order: z.enum(['recent', 'name', 'size']).default('recent'),
  format: z.string().max(100).optional(),
  tag: z.string().max(80).optional(),
  dateFrom: z.iso.date().optional(),
  dateTo: z.iso.date().optional(),
  addedFrom: z.iso.date().optional(),
  addedTo: z.iso.date().optional(),
  minSize: z.coerce.number().int().min(0).optional(),
  maxSize: z.coerce.number().int().min(0).optional(),
  offset,
});
const patch = z.strictObject({
  name: name.optional(),
  description: description.optional(),
  documentDate: z.iso.date().nullable().optional(),
  tags: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(80)
        .refine((value) => !value.includes('\0')),
    )
    .max(30)
    .optional(),
  folderId: uuid.optional(),
  favorite: z.boolean().optional(),
  action: z
    .enum([
      'archive',
      'unarchive',
      'trash',
      'restore',
      'approve',
      'reject',
      'retry',
      'request-removal',
      'reject-removal',
      'approve-removal',
    ])
    .optional(),
});

const fields = `item.id, item.folder_id AS "folderId", item.name, item.original_name AS "originalName",
  item.description, item.tags, item.mime, object.size_bytes::integer AS size,
  item.document_date::text AS "documentDate", item.created_at AS "createdAt", item.updated_at AS "updatedAt",
  item.state, job.status AS processing, job.page_count AS "pageCount",
  job.text_status AS "textStatus", job.total_pages AS "totalPages",
  item.archived_at IS NOT NULL AS archived, item.trashed_at IS NOT NULL AS trashed,
  item.source_path AS "sourcePath",
  EXISTS (SELECT 1 FROM public.document_favorites favorite WHERE favorite.document_id=item.id
    AND favorite.user_id=family_scope.actor()) AS favorite,
  COALESCE(family_scope.member_role()='administrator'
    OR (item.state='published' AND family_scope.folder_level(item.folder_id)='organize'),false)
    AS "canOrganize"`;
const catalog = `FROM family_scope.documents item
  JOIN public.media_objects object USING(owner_id,sha256)
  JOIN public.document_processing job ON job.document_id=item.id`;

export function documentsRoutes(dependencies: DocumentsDependencies) {
  const { db, error, scope } = dependencies;
  const router = Router();
  let uploads = 0;
  router.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    next();
  });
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

  router.get('/folders', async (_req, res) => {
    res.json(
      await db.query(`SELECT id, parent_id AS "parentId", name, description,
        COALESCE(family_scope.member_role()='administrator' OR family_scope.folder_level(id)='organize',false) AS "canOrganize"
        FROM family_scope.document_folders ORDER BY lower(name),id`),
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

  router.get('/', async (req, res) => {
    const input = parse(filters, req.query);
    if (['trash', 'review', 'removals'].includes(input.view)) requireAdmin();
    const values: unknown[] = [];
    const bind = (value: unknown) => `$${values.push(value)}`;
    const conditions = [
      input.view === 'trash'
        ? 'item.trashed_at IS NOT NULL'
        : 'item.trashed_at IS NULL',
      input.view === 'review'
        ? "item.state='pending'"
        : input.view === 'contributions'
          ? "item.submitted_by=family_scope.actor() AND item.state IN ('pending','rejected')"
          : "item.state='published'",
    ];
    if (input.view !== 'trash')
      conditions.push(
        input.view === 'archive'
          ? 'item.archived_at IS NOT NULL'
          : 'item.archived_at IS NULL',
      );
    if (input.view === 'favorites')
      conditions.push(
        'EXISTS (SELECT 1 FROM public.document_favorites WHERE document_id=item.id AND user_id=family_scope.actor())',
      );
    if (input.view === 'removals')
      conditions.push(
        "EXISTS (SELECT 1 FROM public.document_removals WHERE document_id=item.id AND state='pending')",
      );
    if (input.folder) conditions.push(`item.folder_id=${bind(input.folder)}`);
    if (input.format) conditions.push(`item.mime=${bind(input.format)}`);
    if (input.tag) conditions.push(`${bind(input.tag)}=ANY(item.tags)`);
    if (input.dateFrom)
      conditions.push(`item.document_date >= ${bind(input.dateFrom)}`);
    if (input.dateTo)
      conditions.push(`item.document_date <= ${bind(input.dateTo)}`);
    if (input.addedFrom)
      conditions.push(`item.created_at >= ${bind(input.addedFrom)}::date`);
    if (input.addedTo)
      conditions.push(
        `item.created_at < ${bind(input.addedTo)}::date + interval '1 day'`,
      );
    if (input.minSize !== undefined)
      conditions.push(`object.size_bytes >= ${bind(input.minSize)}`);
    if (input.maxSize !== undefined)
      conditions.push(`object.size_bytes <= ${bind(input.maxSize)}`);
    let snippet = 'NULL';
    if (input.q) {
      const term = bind(input.q);
      const words = `plainto_tsquery('simple',${term})`;
      const match = `to_tsvector('simple',job.content) @@ ${words}`;
      conditions.push(
        `(strpos(lower(concat_ws(' ',item.name,item.original_name,item.description,array_to_string(item.tags,' '))),lower(${term}))>0 OR ${match})`,
      );
      snippet = `CASE WHEN item.state='published' AND ${match}
        THEN ts_headline('simple',job.content,${words},'MaxFragments=1,MinWords=4,MaxWords=14,StartSel=[,StopSel=]') END`;
    }
    const order = {
      recent: 'item.created_at DESC',
      name: 'lower(item.name)',
      size: 'object.size_bytes DESC',
    }[input.order];
    const rows: DocumentItem[] = await db.query(
      `SELECT ${fields}, ${snippet} AS snippet ${catalog}
       WHERE ${conditions.join(' AND ')} ORDER BY ${order},item.id DESC LIMIT 31 OFFSET ${bind(input.offset)}`,
      values,
    );
    res.json({
      items: rows.slice(0, 30),
      nextOffset: rows.length > 30 ? input.offset + 30 : null,
    });
  });
  router.post('/upload', async (req, res) => {
    if (
      !req.is('application/octet-stream') ||
      (req.get('content-encoding') &&
        req.get('content-encoding') !== 'identity')
    )
      throw error(415, 'INVALID_CONTENT_TYPE', 'Envía el archivo original.');
    const input = parse(
      z.strictObject({
        folder: uuid,
        sourcePath: sourcePath.optional(),
        preserveFolders: z.enum(['1']).optional(),
      }),
      req.query,
    );
    let filename: string;
    try {
      filename = decodeURIComponent(req.get('x-photos-filename') ?? '');
    } catch {
      throw error(400, 'INVALID_INPUT', 'Revisa el nombre del archivo.');
    }
    filename = parse(name, filename);
    const uploadId = parse(uuid, req.get('x-photos-upload-id'));
    const length = parse(
      z.coerce.number().int().min(1),
      req.get('content-length') ?? req.get('x-photos-size'),
    );
    if (length > dependencies.maxBytes)
      throw error(
        413,
        'MEDIA_TOO_LARGE',
        'El documento supera el límite de carga.',
      );
    if (uploads >= 2)
      throw error(
        429,
        'UPLOAD_BUSY',
        'Hay dos cargas en curso. Reintenta más tarde.',
      );
    await folder(db, input.folder);
    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once('close', abort);
    uploads++;
    try {
      const owner = scope().owner;
      const response = await dependencies.stage(
        scope(),
        filename,
        req,
        length,
        controller.signal,
        (file, publish) =>
          db.transaction(async (manager) => {
            const actor = scope().actor;
            let target = await folder(manager, input.folder);
            const [existing] = await manager.query(
              'SELECT id,sha256 FROM public.documents WHERE owner_id=$1 AND submitted_by=$2 AND upload_id=$3',
              [owner, actor, uploadId],
            );
            if (existing) {
              if (existing.sha256 !== file.sha256)
                throw error(
                  409,
                  'DOCUMENT_UPLOAD_CONFLICT',
                  'Selecciona el mismo archivo para reintentar.',
                );
              return { id: existing.id, pending: !administrator() };
            }
            if (
              input.preserveFolders &&
              input.sourcePath &&
              target.canOrganize
            ) {
              for (const segment of input.sourcePath.split('/').slice(0, -1)) {
                const label = parse(folderName, segment);
                const [child] = await manager.query(
                  'SELECT id FROM family_scope.document_folders WHERE parent_id=$1 AND lower(name)=lower($2)',
                  [target.id, label],
                );
                target = await folder(
                  manager,
                  child?.id ?? (await insertFolder(manager, target.id, label)),
                );
              }
            }
            if (dependencies.quotaBytes !== undefined) {
              await manager.query(
                'SELECT id FROM public.libraries WHERE id=$1 FOR NO KEY UPDATE',
                [owner],
              );
              const [quota] = await manager.query(
                `SELECT EXISTS (SELECT 1 FROM public.media_objects WHERE owner_id=$1 AND sha256=$2)
                OR COALESCE(sum(size_bytes),0)+$3::bigint <= $4::bigint AS allowed
                FROM public.media_objects WHERE owner_id=$1`,
                [owner, file.sha256, file.size, dependencies.quotaBytes],
              );
              if (!quota.allowed)
                throw error(
                  413,
                  'LIBRARY_QUOTA',
                  'La biblioteca alcanzó su cuota de almacenamiento.',
                );
            }
            await publish();
            await manager.query(
              'INSERT INTO public.media_objects(owner_id,sha256,size_bytes,mime) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
              [owner, file.sha256, file.size, file.mime],
            );
            const id = randomUUID();
            const pending = !administrator();
            await manager.query(
              `INSERT INTO public.documents(id,owner_id,sha256,folder_id,submitted_by,upload_id,original_name,name,source_path,state,mime)
             VALUES($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,$10)`,
              [
                id,
                owner,
                file.sha256,
                target.id,
                actor,
                uploadId,
                filename,
                input.sourcePath ?? null,
                pending ? 'pending' : 'published',
                file.mime,
              ],
            );
            await manager.query(
              'INSERT INTO public.document_processing(document_id) VALUES($1)',
              [id],
            );
            await record(manager, id, pending ? 'contributed' : 'uploaded');
            return { id, pending };
          }),
      );
      res.status(response.pending ? 202 : 201).json(response);
    } finally {
      res.off('close', abort);
      uploads--;
    }
  });

  async function update(
    manager: EntityManager,
    id: string,
    input: z.infer<typeof patch>,
  ) {
    const item = await document(manager, id);
    const action = input.action;
    const actor = scope().actor;
    if (input.favorite !== undefined) {
      if (item.state !== 'published' || item.trashed) throw missing();
      await manager.query(
        input.favorite
          ? 'INSERT INTO public.document_favorites(document_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING'
          : 'DELETE FROM public.document_favorites WHERE document_id=$1 AND user_id=$2',
        [id, actor],
      );
      await record(manager, id, input.favorite ? 'favorited' : 'unfavorited');
    }
    if (action === 'request-removal') {
      if (item.state !== 'published' || item.trashed) throw missing();
      await manager.query(
        `INSERT INTO public.document_removals(document_id,user_id) VALUES($1,$2)
        ON CONFLICT(document_id,user_id) DO UPDATE SET state='pending',created_at=now()`,
        [id, actor],
      );
      await record(manager, id, action);
      return;
    }
    if (action === 'approve-removal' || action === 'reject-removal') {
      requireAdmin();
      const [updated] = await manager.query(
        `WITH updated AS (
          UPDATE public.document_removals SET state=$2 WHERE document_id=$1 AND state='pending' RETURNING document_id
        ) SELECT count(*)::integer AS count FROM updated`,
        [id, action === 'approve-removal' ? 'approved' : 'rejected'],
      );
      if (!updated.count)
        throw error(
          409,
          'DOCUMENT_STATE_CHANGED',
          'La solicitud ya se revisó.',
        );
      if (action === 'approve-removal')
        await manager.query(
          'UPDATE public.documents SET trashed_at=now(),updated_at=now() WHERE id=$1',
          [id],
        );
      await record(manager, id, action);
      return;
    }
    if (action === 'retry') {
      if (!item.canOrganize || !canReadBytes(item)) throw denied();
      await manager.query(
        "UPDATE public.document_processing SET status='pending',content='',page_count=NULL,total_pages=NULL,text_status='unknown' WHERE document_id=$1 AND (status='failed' OR (status='ready' AND text_status IN ('partial','unavailable')))",
        [id],
      );
      await record(manager, id, action);
      return;
    }
    const editing =
      input.name !== undefined ||
      input.description !== undefined ||
      input.documentDate !== undefined ||
      input.tags !== undefined ||
      input.folderId !== undefined;
    if (!action && !editing) return;
    if (
      action === 'approve' ||
      action === 'reject' ||
      action === 'trash' ||
      action === 'restore'
    )
      requireAdmin();
    if (!item.canOrganize || (item.trashed && action !== 'restore'))
      throw denied();
    if (
      item.state !== 'published' &&
      action &&
      ['archive', 'unarchive', 'trash', 'restore'].includes(action)
    )
      throw error(
        409,
        'DOCUMENT_STATE_CHANGED',
        'La aportación debe publicarse primero.',
      );
    if (
      (action === 'approve' || action === 'reject') &&
      item.state !== 'pending'
    )
      throw error(409, 'DOCUMENT_STATE_CHANGED', 'La aportación ya se revisó.');
    if (input.folderId) {
      const destination = await folder(manager, input.folderId, true);
      if (
        !administrator() &&
        destination.root !== (await folder(manager, item.folderId)).root
      )
        throw denied();
    }
    await manager.query(
      `UPDATE public.documents SET name=$2,description=$3,document_date=$4,tags=$5,folder_id=$6,state=$7,
        archived_at=CASE WHEN $8='archive' THEN now() WHEN $8='unarchive' THEN NULL ELSE archived_at END,
        trashed_at=CASE WHEN $8='trash' THEN now() WHEN $8='restore' THEN NULL ELSE trashed_at END,updated_at=now()
        WHERE id=$1 AND owner_id=$9`,
      [
        id,
        input.name ?? item.name,
        input.description ?? item.description,
        input.documentDate === undefined
          ? item.documentDate
          : input.documentDate,
        input.tags ? [...new Set(input.tags)] : item.tags,
        input.folderId ?? item.folderId,
        action === 'approve'
          ? 'published'
          : action === 'reject'
            ? 'rejected'
            : item.state,
        action ?? null,
        scope().owner,
      ],
    );
    await record(manager, id, action ?? (input.folderId ? 'moved' : 'edited'));
  }

  router.patch('/batch', async (req, res) => {
    const { ids, changes } = parse(
      z.strictObject({ ids: z.array(uuid).min(1).max(100), changes: patch }),
      req.body,
    );
    await db.transaction(async (manager) => {
      for (const id of new Set(ids)) await update(manager, id, changes);
    });
    res.sendStatus(204);
  });
  router.get('/:id', async (req, res) => {
    const {
      sha256: _sha,
      submittedBy: _actor,
      ...item
    } = await document(db, parse(uuid, req.params.id));
    res.json(item);
  });
  router.patch('/:id', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const changes = parse(patch, req.body);
    await db.transaction((manager) => update(manager, id, changes));
    res.sendStatus(204);
  });
  router.get('/:id/history', async (req, res) => {
    const id = parse(uuid, req.params.id);
    res.json(
      await db.query(
        `SELECT event.action, actor.name AS actor, member.name AS effective, event.created_at AS "createdAt"
      FROM family_scope.documents item JOIN public.document_history event ON event.document_id=item.id
      LEFT JOIN public.users actor ON actor.id=event.actor_id LEFT JOIN public.users member ON member.id=event.effective_id
      WHERE item.id=$1 AND (item.state='published' OR item.submitted_by=family_scope.actor() OR family_scope.member_role()='administrator')
      ORDER BY event.id DESC LIMIT 50`,
        [id],
      ),
    );
  });
  router.get('/:id/original', async (req, res) => {
    const item = await document(db, parse(uuid, req.params.id));
    if (!canReadBytes(item)) throw missing();
    const original = await dependencies.original(scope().owner, item.sha256);
    if (original.size !== item.size) {
      original.stream.destroy();
      throw error(
        503,
        'DOCUMENT_ORIGINAL_MISSING',
        'El original no está disponible.',
      );
    }
    res
      .attachment(item.originalName)
      .type('application/octet-stream')
      .set('Content-Length', String(original.size));
    await pipeline(original.stream, res);
  });
  router.get('/:id/text', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const item = await document(db, id);
    if (
      !canReadBytes(item) ||
      !['text/plain', 'text/csv'].includes(item.mime) ||
      item.processing !== 'ready'
    )
      throw missing();
    const [result] = await db.query(
      'SELECT content,text_status AS "textStatus" FROM public.document_processing WHERE document_id=$1',
      [id],
    );
    if (!result) throw missing();
    res.json(result);
  });
  router.get('/:id/pages/:page', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const page = parse(
      z.coerce.number().int().min(1).max(100),
      req.params.page,
    );
    const item = await document(db, id);
    if (
      !canReadBytes(item) ||
      item.processing !== 'ready' ||
      !item.pageCount ||
      page > item.pageCount
    )
      throw missing();
    if (item.mime === 'image/jpeg' || item.mime === 'image/png') {
      const original = await dependencies.original(scope().owner, item.sha256);
      if (original.size !== item.size) {
        original.stream.destroy();
        throw missing();
      }
      res.type(item.mime).set('Content-Length', String(original.size));
      await pipeline(original.stream, res);
    } else {
      const image = await dependencies.page(scope().owner, id, page);
      res.type('image/png');
      await pipeline(image, res);
    }
  });
  return router;
}

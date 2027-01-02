import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import {
  type DocumentAnnexKind,
  unsupportedDocumentMessage,
} from '@photos/shared';
import type { Router } from 'express';
import type { EntityManager } from 'typeorm';
import { z } from 'zod';

import { maxAnnexes } from './annexes.js';
import {
  annexKind,
  annexLabel,
  batchLabel,
  description,
  folderName,
  name,
  sourcePath,
  uuid,
} from './schemas.js';
import type { DocumentServices } from './service.js';
import type { DocumentsDependencies } from './types.js';

/** Root folder that receives uploads sent without a destination. */
export const inboxFolderName = 'Bandeja de entrada';

/** Metadata of one incoming original, shared by HTTP uploads and local imports. */
export type IngestInput = {
  folder?: string;
  sourcePath?: string;
  preserveFolders?: boolean;
  mode: 'inbox' | 'folder';
  batch?: string;
  batchLabel?: string;
  annexOf?: string;
  annexKind?: DocumentAnnexKind;
  annexLabel?: string;
  note?: string;
  displayName?: string;
};
type Staged = { sha256: string; size: number; mime: string };

/** Official Documents ingestion: destination, folders, quota, catalog row and history. */
export function createIngest(
  {
    scope,
    error,
    parse,
    folder,
    insertFolder,
    administrator,
    record,
    document,
    missing,
  }: DocumentServices,
  dependencies: DocumentsDependencies,
) {
  async function inboxFolder(manager: Pick<EntityManager, 'query'>) {
    const find = async () => {
      const [row]: { id: string }[] = await manager.query(
        'SELECT id FROM family_scope.document_folders WHERE parent_id IS NULL AND lower(name)=lower($1) ORDER BY id LIMIT 1',
        [inboxFolderName],
      );
      return row?.id;
    };
    let id = await find();
    if (!id && administrator()) {
      await manager.query(
        `INSERT INTO public.album_folders(id,owner_id,parent_id,application,name,description)
         VALUES ($1,$2,NULL,'documents',$3,$4) ON CONFLICT DO NOTHING`,
        [
          randomUUID(),
          scope().owner,
          inboxFolderName,
          'Documentos subidos sin carpeta, pendientes de organizar.',
        ],
      );
      id = await find();
    }
    if (!id)
      throw error(
        409,
        'DOCUMENT_INBOX_UNAVAILABLE',
        'Elige una carpeta de destino para tus documentos.',
      );
    return folder(manager, id);
  }
  /**
   * Stores the staged original and its catalog entry. With `skipDuplicates`,
   * an original already in the library is not added again.
   */
  async function commit(
    manager: EntityManager,
    file: Staged,
    publish: () => Promise<unknown>,
    filename: string,
    uploadId: string,
    input: IngestInput,
    skipDuplicates = false,
  ): Promise<{
    id: string;
    pending: boolean;
    existing?: true;
    duplicate?: true;
  }> {
    const owner = scope().owner;
    const actor = scope().actor;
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
      return { id: existing.id, pending: !administrator(), existing: true };
    }
    if (skipDuplicates) {
      const [same] = await manager.query(
        'SELECT id FROM public.documents WHERE owner_id=$1 AND sha256=$2 AND trashed_at IS NULL ORDER BY created_at LIMIT 1',
        [owner, file.sha256],
      );
      if (same) return { id: same.id, pending: false, duplicate: true };
    }
    let target = input.folder
      ? await folder(manager, input.folder)
      : input.annexOf
        ? await folder(
            manager,
            (await document(manager, input.annexOf)).folderId,
          )
        : await inboxFolder(manager);
    let position: number | null = null;
    if (input.annexOf) {
      // Lock the main document so concurrent uploads keep positions and limits consistent.
      await manager.query(
        'SELECT id FROM public.documents WHERE id=$1 AND owner_id=$2 FOR UPDATE',
        [input.annexOf, owner],
      );
      const parent = await document(manager, input.annexOf);
      if (parent.trashed || parent.state !== 'published' || parent.annexOf)
        throw missing();
      target = await folder(manager, parent.folderId);
      const [annexes] = await manager.query(
        `SELECT count(*)::integer AS count, COALESCE(max(annex_position)+1,0)::integer AS next,
            COALESCE(bool_or(sha256=$2),false) OR $3=$2 AS duplicate
           FROM public.documents WHERE annex_of=$1 AND trashed_at IS NULL`,
        [parent.id, file.sha256, parent.sha256],
      );
      if (annexes.duplicate)
        throw error(
          409,
          'DOCUMENT_ANNEX_EXISTS',
          'Este archivo ya está anexado a este documento.',
        );
      if (annexes.count >= maxAnnexes)
        throw error(
          409,
          'DOCUMENT_ANNEX_LIMIT',
          `Un documento admite hasta ${maxAnnexes} anexos.`,
        );
      position = annexes.next;
    }
    if (input.batch) {
      await manager.query(
        'INSERT INTO public.document_import_batches(id,owner_id,created_by,label) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING',
        [input.batch, owner, actor, input.batchLabel ?? ''],
      );
      const [batch] = await manager.query(
        'SELECT 1 FROM public.document_import_batches WHERE id=$1 AND owner_id=$2 AND created_by=$3',
        [input.batch, owner, actor],
      );
      if (!batch)
        throw error(
          409,
          'DOCUMENT_UPLOAD_CONFLICT',
          'Inicia una importación nueva.',
        );
    }
    if (
      !input.annexOf &&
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
      `INSERT INTO public.documents(id,owner_id,sha256,folder_id,submitted_by,upload_id,original_name,name,source_path,state,mime,
         organization,organized_at,organized_by,import_batch_id,description,annex_of,annex_kind,annex_label,annex_position)
       VALUES($1,$2,$3,$4,$5,$6,$7,$13,$8,$9,$10,$11,
         CASE WHEN $11='organized' THEN now() END,CASE WHEN $11='organized' THEN $5::uuid END,$12,
         $14,$15,$16,$17,$18)`,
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
        // Annexes follow their main document, so they never wait in the inbox.
        input.mode === 'folder' || input.annexOf ? 'organized' : 'pending',
        input.batch ?? null,
        input.displayName ?? filename,
        input.note ?? '',
        input.annexOf ?? null,
        input.annexKind ?? null,
        input.annexKind === 'other' ? input.annexLabel || null : null,
        position,
      ],
    );
    await manager.query(
      'INSERT INTO public.document_processing(document_id) VALUES($1)',
      [id],
    );
    await record(manager, id, pending ? 'contributed' : 'uploaded');
    if (input.annexOf) await record(manager, input.annexOf, 'annex-added');
    return { id, pending };
  }
  return { commit };
}

/**
 * Stages and stores one inbox upload outside the HTTP route, for resumable
 * sessions. Same validation, quota, duplicate and idempotency rules as `/upload`.
 * `linked` runs in the same transaction once the catalog row exists.
 */
export function createInboxIngest(
  services: DocumentServices,
  dependencies: DocumentsDependencies,
) {
  const { commit } = createIngest(services, dependencies);
  return async (
    filename: string,
    uploadId: string,
    input: Readable,
    length: number,
    signal: AbortSignal,
    linked?: (
      manager: EntityManager,
      stored: { id: string; pending: boolean },
    ) => Promise<void>,
  ) => {
    const checked = services.parse(name, filename);
    const unsupported = unsupportedDocumentMessage(checked);
    if (unsupported)
      throw services.error(415, 'UNSUPPORTED_DOCUMENT_FORMAT', unsupported);
    if (length > dependencies.maxBytes)
      throw services.error(
        413,
        'MEDIA_TOO_LARGE',
        'El documento supera el límite de carga.',
      );
    return dependencies.stage(
      services.scope(),
      checked,
      input,
      length,
      signal,
      (file, publish) =>
        services.db.transaction(async (manager) => {
          const stored = await commit(
            manager,
            file,
            publish,
            checked,
            uploadId,
            { mode: 'inbox' },
          );
          await linked?.(manager, stored);
          return stored;
        }),
    );
  };
}

export function registerUpload(
  router: Router,
  services: DocumentServices,
  dependencies: DocumentsDependencies,
) {
  const { db, scope, error, parse, folder } = services;
  const { commit } = createIngest(services, dependencies);
  let uploads = 0;
  router.post('/upload', async (req, res) => {
    let filename: string;
    try {
      filename = decodeURIComponent(req.get('x-photos-filename') ?? '');
    } catch {
      throw error(400, 'INVALID_INPUT', 'Revisa el nombre del archivo.');
    }
    filename = parse(name, filename);
    const unsupported = unsupportedDocumentMessage(filename);
    if (unsupported)
      throw error(415, 'UNSUPPORTED_DOCUMENT_FORMAT', unsupported);
    if (
      !req.is('application/octet-stream') ||
      (req.get('content-encoding') &&
        req.get('content-encoding') !== 'identity')
    )
      throw error(
        415,
        'INVALID_CONTENT_TYPE',
        'El archivo no llegó como datos binarios sin comprimir (application/octet-stream). Vuelve a subirlo desde Documentos.',
      );
    const input = parse(
      z.strictObject({
        // Without a folder the document goes to the shared inbox folder.
        folder: uuid.optional(),
        sourcePath: sourcePath.optional(),
        preserveFolders: z.enum(['1']).optional(),
        // Inbox is the default: the document keeps its folder but waits to be organized.
        mode: z.enum(['inbox', 'folder']).default('inbox'),
        batch: uuid.optional(),
        batchLabel: batchLabel.optional(),
        annexOf: uuid.optional(),
        annexKind: annexKind.optional(),
        annexLabel: annexLabel.optional(),
        note: description.pipe(z.string().max(500)).optional(),
        displayName: name.optional(),
      }),
      req.query,
    );
    if (Boolean(input.annexOf) !== Boolean(input.annexKind))
      throw error(400, 'INVALID_INPUT', 'Elige el tipo de anexo.');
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
    if (uploads >= 2) {
      res.set('Retry-After', '2');
      throw error(
        429,
        'UPLOAD_BUSY',
        'Hay dos cargas en curso. Espera unos segundos y vuelve a intentarlo.',
      );
    }
    if (input.folder) await folder(db, input.folder);
    else if (input.mode !== 'inbox' && !input.annexOf)
      throw error(400, 'INVALID_INPUT', 'Elige una carpeta de destino.');
    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once('close', abort);
    uploads++;
    try {
      const response = await dependencies.stage(
        scope(),
        filename,
        req,
        length,
        controller.signal,
        (file, publish) =>
          db.transaction((manager) =>
            commit(manager, file, publish, filename, uploadId, {
              ...input,
              preserveFolders: Boolean(input.preserveFolders),
            }),
          ),
      );
      res
        .status(response.pending ? 202 : 201)
        .json({ id: response.id, pending: response.pending });
    } finally {
      res.off('close', abort);
      uploads--;
    }
  });
}

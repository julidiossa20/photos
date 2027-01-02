import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { documentsInboxIngest } from '@photos/documents-api';
import { linkReceipt, receiptTargetState } from '@photos/home-api';
import {
  type ReceiptLink,
  type ReceiptLinkOutcome,
  receiptLinkMessages,
  type UploadCompletion,
  type UploadResult,
  type UploadSession,
  type UploadTarget,
  unsupportedDocumentMessage,
  uploadChunkBytes,
  type uploadSessionInputSchema,
} from '@photos/shared';
import type { DataSource } from 'typeorm';
import type { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { currentUser } from '../auth/session-middleware.js';
import { documentsDependencies } from '../documents/integration.js';
import { currentFamily, withFamilyScope } from '../family/scope.js';
import { ingestMediaUpload } from '../media/upload.js';
import { enforceSize, readLimits } from '../storage/upload-limits.js';
import type { StorageSettings } from '../storage/volume.js';
import {
  appendChunk,
  digestStaged,
  ensureFreeSpace,
  openStaged,
  removeStaged,
} from './store.js';

/** Open sessions each person may keep at once. */
export const maxOpenSessions = 20;
const inactivity = "interval '48 hours'";
const receiptRetention = "interval '365 days'";
// Longer than the server request timeout, so a lease never expires mid-request.
const writerLease = "interval '6 minutes'";
const completionLease = "interval '30 minutes'";

type Row = {
  id: string;
  user_id: string;
  library_id: string;
  client_upload_id: string;
  target: UploadTarget;
  file_name: string;
  mime_type: string;
  size_bytes: string;
  received_bytes: string;
  client_sha256: string | null;
  sha256: string | null;
  status: UploadSession['status'];
  writer_busy?: boolean;
  lease_busy?: boolean;
  result: Receipt | null;
  expires_at: Date;
  link_kind: ReceiptLink['kind'] | null;
  link_id: string | null;
};
type Receipt = {
  itemId?: string;
  completion?: UploadCompletion;
  error?: { status: number; code: string; message: string };
};
type Input = z.output<typeof uploadSessionInputSchema>;
type Locals = Record<string, unknown>;

const columns = `*, writer_until > now() AS writer_busy, lease_until > now() AS lease_busy`;

function sessionLink(row: Row): ReceiptLink | undefined {
  return row.link_kind && row.link_id
    ? { kind: row.link_kind, id: row.link_id }
    : undefined;
}

export function sessionView(row: Row): UploadSession {
  return {
    id: row.id,
    offset: Number(row.received_bytes),
    size: Number(row.size_bytes),
    chunkSize: uploadChunkBytes,
    status: row.status,
    expiresAt: new Date(row.expires_at).toISOString(),
    ...(row.status === 'completed' && row.result?.completion?.result
      ? { result: row.result.completion.result }
      : {}),
  };
}

const notFound = () =>
  new HttpError(
    404,
    'UPLOAD_SESSION_NOT_FOUND',
    'La carga no existe o ya caducó.',
  );

/** 409 whose body also carries the offset the client must resume from. */
export class OffsetConflict extends HttpError {
  constructor(
    public offset: number,
    code = 'UPLOAD_OFFSET_MISMATCH',
    message = 'La carga continúa desde otra posición.',
  ) {
    super(409, code, message);
  }
}

export function uploadSessions(
  db: DataSource,
  scoped: DataSource,
  config: Config,
  storage: StorageSettings,
) {
  let completing = 0;
  const documents = documentsInboxIngest(
    documentsDependencies(scoped, db, config, storage),
  );

  async function find(locals: Locals, id: string) {
    const [row]: Row[] = await db.query(
      `SELECT ${columns} FROM public.upload_sessions WHERE id=$1 AND user_id=$2`,
      [id, currentUser(locals).id],
    );
    if (!row) throw notFound();
    return row;
  }

  async function checkAdmission(target: UploadTarget, input: Input) {
    const scope = currentFamily();
    if (!scope)
      throw new HttpError(403, 'FAMILY_ACCESS_DENIED', 'Acceso denegado.');
    const limits = await readLimits(scoped);
    if (target === 'media') {
      enforceSize(input.size, limits.media, 'El archivo');
      if (input.size > storage.maxBytes)
        throw new HttpError(
          413,
          'MEDIA_TOO_LARGE',
          'El archivo supera el límite de almacenamiento.',
        );
    } else {
      const unsupported = unsupportedDocumentMessage(input.fileName);
      if (unsupported)
        throw new HttpError(415, 'UNSUPPORTED_DOCUMENT_FORMAT', unsupported);
      enforceSize(input.size, limits.documents, 'El documento');
      if (input.size > Math.min(storage.maxBytes, config.DOCUMENT_MAX_BYTES))
        throw new HttpError(
          413,
          'MEDIA_TOO_LARGE',
          'El documento supera el límite de carga.',
        );
    }
    if (storage.quotaBytes !== undefined) {
      const [usage]: { used: string }[] = await db.query(
        'SELECT COALESCE(sum(size_bytes),0)::text AS used FROM public.media_objects WHERE owner_id=$1',
        [scope.owner],
      );
      if (Number(usage?.used ?? 0) + input.size > storage.quotaBytes)
        throw new HttpError(
          413,
          'LIBRARY_QUOTA',
          'La biblioteca alcanzó su cuota de almacenamiento.',
        );
    }
    return scope.owner;
  }

  /** The record must exist and the person must reach Home and Documents. */
  async function checkLink(link: ReceiptLink) {
    const scope = currentFamily();
    if (!scope)
      throw new HttpError(403, 'FAMILY_ACCESS_DENIED', 'Acceso denegado.');
    const state = await receiptTargetState(db, scope, link);
    if (state === 'access_denied')
      throw new HttpError(
        403,
        'RECEIPT_LINK_DENIED',
        receiptLinkMessages.access_denied,
      );
    if (state === 'target_missing')
      throw new HttpError(
        404,
        'RECEIPT_TARGET_NOT_FOUND',
        receiptLinkMessages.target_missing,
      );
  }

  /** Links an already stored document again, for duplicates and retries. */
  async function relink(
    row: Row,
    documentId: string,
  ): Promise<ReceiptLinkOutcome | undefined> {
    const link = sessionLink(row);
    const scope = currentFamily();
    if (!link || !scope) return undefined;
    return scoped.transaction((manager) =>
      linkReceipt(manager, scope, link, documentId, row.id),
    );
  }

  async function create(locals: Locals, input: Input) {
    const user = currentUser(locals).id;
    const existing = async () => {
      const [row]: Row[] = await db.query(
        `SELECT ${columns} FROM public.upload_sessions WHERE user_id=$1 AND client_upload_id=$2`,
        [user, input.clientUploadId],
      );
      if (
        row &&
        (row.target !== input.target ||
          Number(row.size_bytes) !== input.size ||
          (row.link_kind ?? null) !== (input.link?.kind ?? null) ||
          (row.link_id ?? null) !== (input.link?.id ?? null))
      )
        throw new HttpError(
          409,
          'UPLOAD_SESSION_CONFLICT',
          'Este identificador ya corresponde a otra carga.',
        );
      return row;
    };
    const previous = await existing();
    if (previous) return { created: false, session: sessionView(previous) };
    const owner = await withFamilyScope(db, locals, input.target, async () => {
      const admitted = await checkAdmission(input.target, input);
      if (input.link) await checkLink(input.link);
      return admitted;
    });
    const [open]: { count: number }[] = await db.query(
      "SELECT count(*)::integer AS count FROM public.upload_sessions WHERE user_id=$1 AND status IN ('open','processing')",
      [user],
    );
    if ((open?.count ?? 0) >= maxOpenSessions)
      throw new HttpError(
        429,
        'UPLOAD_SESSION_LIMIT',
        `Hay ${maxOpenSessions} cargas abiertas. Termina o cancela alguna antes de empezar otra.`,
      );
    await ensureFreeSpace(storage, input.size);
    const [row]: Row[] = await db.query(
      `INSERT INTO public.upload_sessions (id,user_id,library_id,client_upload_id,target,file_name,mime_type,
         size_bytes,last_modified,client_sha256,link_kind,link_id,expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now() + ${inactivity})
       ON CONFLICT (user_id,client_upload_id) DO NOTHING
       RETURNING ${columns}`,
      [
        randomUUID(),
        user,
        owner,
        input.clientUploadId,
        input.target,
        input.fileName,
        input.mimeType,
        input.size,
        input.lastModified ?? null,
        input.sha256 ?? null,
        input.link?.kind ?? null,
        input.link?.id ?? null,
      ],
    );
    if (row) return { created: true, session: sessionView(row) };
    const raced = await existing();
    if (!raced) throw notFound();
    return { created: false, session: sessionView(raced) };
  }

  async function write(
    locals: Locals,
    id: string,
    offset: number,
    length: number,
    input: Readable,
  ) {
    const [claimed]: Row[] = await db.query(
      `UPDATE public.upload_sessions SET writer_until = now() + ${writerLease}, updated_at = now()
        WHERE id=$1 AND user_id=$2 AND status='open' AND received_bytes=$3
          AND (writer_until IS NULL OR writer_until < now())
        RETURNING ${columns}`,
      [id, currentUser(locals).id, offset],
    );
    if (!claimed) {
      const row = await find(locals, id);
      const current = Number(row.received_bytes);
      if (row.status !== 'open')
        throw new OffsetConflict(
          current,
          'UPLOAD_SESSION_CLOSED',
          'Esta carga ya no admite más datos.',
        );
      if (current !== offset) throw new OffsetConflict(current);
      throw new OffsetConflict(
        current,
        'UPLOAD_SESSION_BUSY',
        'Otra petición está enviando esta carga. Vuelve a consultar la posición.',
      );
    }
    let stored = 0;
    try {
      if (offset + length > Number(claimed.size_bytes))
        throw new HttpError(
          413,
          'UPLOAD_SIZE_EXCEEDED',
          'El fragmento supera el tamaño declarado del archivo.',
        );
      const result = await appendChunk(storage, id, offset, length, input);
      if (result.lost) {
        await db.query(
          'UPDATE public.upload_sessions SET received_bytes=0, writer_until=NULL, updated_at=now() WHERE id=$1',
          [id],
        );
        throw new OffsetConflict(
          0,
          'UPLOAD_DATA_LOST',
          'El servidor perdió los datos temporales. Vuelve a enviar el archivo desde el principio.',
        );
      }
      stored = result.stored;
      if (!result.interrupted && stored !== length)
        throw new HttpError(
          400,
          'UPLOAD_LENGTH_MISMATCH',
          'El fragmento no tiene la longitud declarada.',
        );
      return offset + stored;
    } finally {
      await db.query(
        `UPDATE public.upload_sessions SET received_bytes = received_bytes + $2, writer_until = NULL,
           updated_at = now(), expires_at = now() + ${inactivity}
          WHERE id=$1 AND status='open' AND received_bytes=$3`,
        [id, stored, offset],
      );
    }
  }

  /** Earlier receipts and catalog rows for the same content or upload id. */
  async function previousDecision(
    row: Row,
    sha256: string,
  ): Promise<(UploadCompletion & { itemId?: string }) | undefined> {
    const scope = currentFamily();
    if (!scope)
      throw new HttpError(403, 'FAMILY_ACCESS_DENIED', 'Acceso denegado.');
    const administrator = scope.role === 'administrator';
    const owner = scope.owner;
    const actor = scope.actor;
    let found: { id: string; rejected: boolean; pending: boolean } | undefined;
    if (row.target === 'media') {
      const keys = administrator
        ? [`upload:${row.client_upload_id}`]
        : [`member:${actor}:upload:${row.client_upload_id}`];
      [found] = await db.query(
        `SELECT item.id, (item.trashed_at IS NOT NULL OR item.contribution_state='rejected') AS rejected,
            item.contribution_state = 'pending' AS pending
           FROM public.media_sources source JOIN public.media item
             ON item.owner_id = source.owner_id AND item.id = source.media_id
          WHERE source.owner_id=$1 AND source.source_key = ANY($2::text[]) LIMIT 1`,
        [owner, keys],
      );
      if (!found)
        [found] = administrator
          ? await db.query(
              `SELECT id, (trashed_at IS NOT NULL OR contribution_state='rejected') AS rejected,
                  contribution_state = 'pending' AS pending
                 FROM public.media WHERE owner_id=$1 AND sha256=$2`,
              [owner, sha256],
            )
          : await db.query(
              `SELECT item.id, (item.trashed_at IS NOT NULL OR item.contribution_state='rejected'
                  OR contribution.state='rejected') AS rejected, contribution.state = 'pending' AS pending
                 FROM public.family_contributions contribution JOIN public.media item
                   ON item.owner_id = contribution.owner_id AND item.id = contribution.media_id
                WHERE contribution.owner_id=$1 AND contribution.user_id=$2 AND contribution.sha256=$3
                ORDER BY contribution.submitted_at DESC LIMIT 1`,
              [owner, actor, sha256],
            );
    } else {
      [found] = await db.query(
        `SELECT id, (trashed_at IS NOT NULL OR state='rejected') AS rejected, state='pending' AS pending
           FROM public.documents
          WHERE owner_id=$1 AND ((submitted_by=$2 AND upload_id=$3) OR (sha256=$4 AND ($5 OR submitted_by=$2)))
          ORDER BY (upload_id=$3) DESC, created_at LIMIT 1`,
        [owner, actor, row.client_upload_id, sha256, administrator],
      );
    }
    if (!found) {
      // A completed session whose item no longer exists was deleted for good.
      const [receipt]: { id: string }[] = await db.query(
        `SELECT id FROM public.upload_sessions
          WHERE library_id=$1 AND target=$2 AND sha256=$3 AND status='completed' AND id<>$4
            AND ($5 OR user_id=$6) AND result ? 'itemId' LIMIT 1`,
        [owner, row.target, sha256, row.id, administrator, row.user_id],
      );
      if (!receipt) return undefined;
      return {
        status: 'completed',
        duplicate: true,
        rejected: true,
        result: { target: row.target, duplicate: true, rejected: true },
      };
    }
    const result: UploadResult = {
      target: row.target,
      duplicate: true,
      ...(found.rejected ? { rejected: true } : {}),
      ...(administrator ? { id: found.id } : {}),
      pending: found.pending,
      ...(found.rejected ? {} : await processing(row.target, found.id)),
    };
    return {
      status: 'completed',
      duplicate: true,
      ...(found.rejected ? { rejected: true } : {}),
      result,
      itemId: found.id,
    };
  }

  async function processing(target: UploadTarget, id: string) {
    const [job]: { status: string }[] =
      target === 'media'
        ? await db.query(
            'SELECT status FROM public.processing_jobs WHERE media_id=$1',
            [id],
          )
        : await db.query(
            'SELECT status FROM public.document_processing WHERE document_id=$1',
            [id],
          );
    if (!job) return {};
    const status = job.status === 'queued' ? 'running' : job.status;
    return { processing: status as UploadResult['processing'] };
  }

  async function ingest(locals: Locals, row: Row, sha256: string) {
    const scope = currentFamily();
    if (scope?.owner !== row.library_id)
      throw new HttpError(
        409,
        'UPLOAD_CONTEXT_CHANGED',
        'La carga empezó en otra biblioteca. Vuelve a iniciarla.',
      );
    const previous = await previousDecision(row, sha256);
    if (previous) {
      if (row.target !== 'document' || previous.rejected || !previous.itemId)
        return previous;
      const link = await relink(row, previous.itemId);
      return link && previous.result
        ? { ...previous, result: { ...previous.result, link } }
        : previous;
    }
    const controller = new AbortController();
    const input = await openStaged(storage, row.id);
    try {
      if (row.target === 'media') {
        const stored = await ingestMediaUpload(scoped, storage, locals, {
          idempotencyKey: row.client_upload_id,
          originalName: row.file_name,
          input,
          expectedBytes: Number(row.size_bytes),
          signal: controller.signal,
        });
        const result: UploadResult = {
          target: 'media',
          ...stored.body,
          ...(await processing('media', stored.id)),
        };
        return { status: 'completed' as const, result, itemId: stored.id };
      }
      const target = sessionLink(row);
      const scope = currentFamily();
      const linked: { outcome?: ReceiptLinkOutcome } = {};
      const stored = await documents(
        row.file_name,
        row.client_upload_id,
        input,
        Number(row.size_bytes),
        controller.signal,
        target && scope
          ? async (manager, document) => {
              linked.outcome = await linkReceipt(
                manager,
                scope,
                target,
                document.id,
                row.id,
              );
            }
          : undefined,
      );
      const result: UploadResult = {
        target: 'document',
        id: stored.id,
        pending: stored.pending,
        ...(stored.existing ? { existing: true, duplicate: true } : {}),
        ...(await processing('document', stored.id)),
        ...(linked.outcome ? { link: linked.outcome } : {}),
      };
      return {
        status: 'completed' as const,
        ...(stored.existing ? { duplicate: true } : {}),
        result,
        itemId: stored.id,
      };
    } finally {
      input.destroy();
    }
  }

  function storedCompletion(row: Row): UploadCompletion {
    const failure = row.result?.error;
    if (row.status === 'failed' && failure)
      throw new HttpError(failure.status, failure.code, failure.message);
    return row.result?.completion ?? { status: 'completed' };
  }

  async function complete(
    locals: Locals,
    id: string,
    busy: () => never,
  ): Promise<{ accepted: boolean; completion: UploadCompletion }> {
    const row = await find(locals, id);
    if (row.status === 'completed' || row.status === 'failed')
      return { accepted: false, completion: storedCompletion(row) };
    if (row.status === 'processing' && row.lease_busy)
      return { accepted: true, completion: { status: 'processing' } };
    const offset = Number(row.received_bytes);
    if (offset !== Number(row.size_bytes))
      throw new OffsetConflict(
        offset,
        'UPLOAD_INCOMPLETE',
        'Faltan datos por enviar.',
      );
    if (completing >= 2) busy();
    const [claimed]: Row[] = await db.query(
      `UPDATE public.upload_sessions SET status='processing', lease_until = now() + ${completionLease}, updated_at=now()
        WHERE id=$1 AND received_bytes = size_bytes
          AND (status='open' OR (status='processing' AND lease_until < now()))
          AND (writer_until IS NULL OR writer_until < now())
        RETURNING ${columns}`,
      [id],
    );
    if (!claimed) {
      const current = await find(locals, id);
      if (current.status === 'completed' || current.status === 'failed')
        return { accepted: false, completion: storedCompletion(current) };
      return { accepted: true, completion: { status: 'processing' } };
    }
    completing++;
    try {
      const sha256 = await digestStaged(
        storage,
        id,
        Number(claimed.size_bytes),
      );
      if (
        !sha256 ||
        (claimed.client_sha256 && claimed.client_sha256 !== sha256)
      ) {
        await removeStaged(storage, id);
        await db.query(
          `UPDATE public.upload_sessions SET status='open', received_bytes=0, lease_until=NULL, updated_at=now()
            WHERE id=$1`,
          [id],
        );
        throw new OffsetConflict(
          0,
          sha256 ? 'UPLOAD_CHECKSUM_MISMATCH' : 'UPLOAD_DATA_LOST',
          sha256
            ? 'El archivo recibido no coincide con su huella SHA-256. Vuelve a enviarlo desde el principio.'
            : 'El servidor perdió los datos temporales. Vuelve a enviar el archivo desde el principio.',
        );
      }
      let outcome: UploadCompletion & { itemId?: string };
      try {
        outcome = await withFamilyScope(db, locals, claimed.target, () =>
          ingest(locals, claimed, sha256),
        );
      } catch (error) {
        const permanent =
          error instanceof HttpError && [409, 415, 422].includes(error.status);
        if (permanent && !(error instanceof OffsetConflict)) {
          await db.query(
            `UPDATE public.upload_sessions SET status='failed', sha256=$2, lease_until=NULL, result=$3,
               updated_at=now() WHERE id=$1`,
            [
              id,
              sha256,
              {
                error: {
                  status: error.status,
                  code: error.code,
                  message: error.message,
                },
              },
            ],
          );
          await removeStaged(storage, id);
        } else
          await db.query(
            `UPDATE public.upload_sessions SET status='open', lease_until=NULL, updated_at=now(),
               expires_at = now() + ${inactivity} WHERE id=$1`,
            [id],
          );
        throw error;
      }
      const { itemId, ...completion } = outcome;
      await db.query(
        `UPDATE public.upload_sessions SET status='completed', sha256=$2, lease_until=NULL, result=$3,
           updated_at=now(), expires_at = now() + ${receiptRetention} WHERE id=$1`,
        [id, sha256, { ...(itemId ? { itemId } : {}), completion }],
      );
      await removeStaged(storage, id);
      return { accepted: false, completion };
    } finally {
      completing--;
    }
  }

  async function cancel(locals: Locals, id: string) {
    const row = await find(locals, id);
    if (row.status === 'completed') return;
    if (row.status === 'processing' && row.lease_busy)
      throw new HttpError(
        409,
        'UPLOAD_SESSION_BUSY',
        'La carga se está incorporando y ya no se puede cancelar.',
      );
    const [removed] = await db.query(
      `DELETE FROM public.upload_sessions WHERE id=$1 AND user_id=$2 AND status<>'completed'
         AND (lease_until IS NULL OR lease_until < now()) RETURNING id`,
      [id, row.user_id],
    );
    if (removed) await removeStaged(storage, id);
  }

  return {
    create,
    get: async (locals: Locals, id: string) =>
      sessionView(await find(locals, id)),
    write,
    complete,
    cancel,
  };
}

/**
 * Deletes sessions without activity for 48 hours and their temporary files, and
 * receipts older than a year. Runs from the processing worker.
 */
export async function expireUploadSessions(
  db: Pick<DataSource, 'query'>,
  storage: StorageSettings,
) {
  const rows: { id: string; status: string }[] = await db.query(
    `DELETE FROM public.upload_sessions WHERE id IN (
       SELECT id FROM public.upload_sessions
        WHERE expires_at < now() AND (lease_until IS NULL OR lease_until < now())
          AND (writer_until IS NULL OR writer_until < now())
        ORDER BY expires_at LIMIT 100)
     RETURNING id, status`,
  );
  for (const row of rows)
    if (row.status !== 'completed') await removeStaged(storage, row.id);
  return rows.length;
}

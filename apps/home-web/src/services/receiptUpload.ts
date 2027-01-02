import type {
  ReceiptLink,
  ReceiptLinkOutcome,
  UploadResult,
} from '@photos/shared';
import { api } from '../client';

const pollDelay = 1500;
const maxPolls = 40;

/**
 * Sends a receipt through a resumable session tied to a bill or movement. The
 * server creates the document and links it in the same transaction; the
 * returned `link` says whether Home linked it or kept it pending.
 */
export async function uploadReceipt(
  file: File,
  link: ReceiptLink,
  progress: (sent: number) => void = () => {},
  signal?: AbortSignal,
): Promise<UploadResult> {
  const session = await api.createUploadSession(
    {
      target: 'document',
      clientUploadId: crypto.randomUUID(),
      fileName: file.name || 'recibo',
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      ...(file.lastModified
        ? { lastModified: new Date(file.lastModified).toISOString() }
        : {}),
      link,
    },
    signal,
  );
  let offset = session.offset;
  while (session.status === 'open' && offset < file.size) {
    progress(offset);
    ({ offset } = await api.uploadChunk(
      session.id,
      offset,
      file.slice(offset, offset + session.chunkSize),
      signal,
    ));
  }
  progress(file.size);
  // Completing again is idempotent: it reports progress or the stored result.
  for (let poll = 0; ; poll++) {
    const completion = await api.completeUploadSession(session.id, signal);
    if (completion.status === 'completed') {
      if (!completion.result) throw new Error('No se pudo guardar el recibo.');
      return completion.result;
    }
    if (poll >= maxPolls)
      throw new Error(
        'Documents sigue procesando el recibo. Revisa el vínculo en unos minutos.',
      );
    await new Promise((resolve) => setTimeout(resolve, pollDelay));
  }
}

/** Tries a pending Home link again; the server checks permissions again. */
export function retryReceiptLink(id: string) {
  return api.home<ReceiptLinkOutcome>(`/receipt-links/${id}/retry`, {
    method: 'POST',
    body: '{}',
  });
}

export type PendingReceiptLink = {
  id: string;
  kind: ReceiptLink['kind'];
  target: string;
  reason: Extract<ReceiptLinkOutcome, { status: 'pending' }>['reason'];
  updatedAt: string;
  document: string | null;
  record: string | null;
};

export function pendingReceiptLinks() {
  return api.home<PendingReceiptLink[]>('/receipt-links');
}

export function discardReceiptLink(id: string) {
  return api.home<void>(`/receipt-links/${id}`, { method: 'DELETE' });
}

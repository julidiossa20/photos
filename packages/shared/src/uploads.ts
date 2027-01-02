import { z } from 'zod';

export const uploadTargets = ['media', 'document'] as const;
export type UploadTarget = (typeof uploadTargets)[number];
export const uploadChunkBytes = 8 * 1024 * 1024;

/** Home records that can receive a receipt uploaded from their own screen. */
export const receiptLinkKinds = ['bill', 'movement'] as const;
export type ReceiptLinkKind = (typeof receiptLinkKinds)[number];
export const receiptLinkSchema = z.strictObject({
  kind: z.enum(receiptLinkKinds),
  id: z.uuid(),
});
export type ReceiptLink = z.infer<typeof receiptLinkSchema>;
export type ReceiptLinkReason =
  | 'document_pending'
  | 'document_missing'
  | 'target_missing'
  | 'access_denied'
  | 'failed';
export const receiptLinkMessages: Record<ReceiptLinkReason, string> = {
  document_pending:
    'El documento espera la aprobación de un administrador. Reintenta el vínculo cuando esté publicado.',
  document_missing: 'El documento ya no está disponible en Documents.',
  target_missing: 'El registro de Home ya no existe o se anuló.',
  access_denied: 'Tu cuenta no puede vincular este documento en Home.',
  failed: 'No se pudo vincular el recibo. Vuelve a intentarlo.',
};
/** Result of linking an uploaded receipt; `pending` keeps the document in Documents until a retry. */
export type ReceiptLinkOutcome = ReceiptLink &
  (
    | { status: 'linked' }
    | { status: 'pending'; pendingId: string; reason: ReceiptLinkReason }
  );

export const uploadSessionInputSchema = z
  .strictObject({
    target: z.enum(uploadTargets),
    clientUploadId: z.uuid(),
    fileName: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .refine((name) => !/[\\/]/.test(name) && !name.includes('\0')),
    mimeType: z.string().trim().min(1).max(160),
    size: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    lastModified: z.iso.datetime({ offset: true }).optional(),
    sha256: z
      .string()
      .regex(/^[0-9a-fA-F]{64}$/)
      .transform((value) => value.toLowerCase())
      .optional(),
    /** Only for documents: the server links the new document to this Home record. */
    link: receiptLinkSchema.optional(),
  })
  .refine((input) => !input.link || input.target === 'document', {
    path: ['link'],
    message: 'Solo los documentos se vinculan a Home.',
  });
export type UploadSessionInput = z.input<typeof uploadSessionInputSchema>;

export type UploadResult = {
  target: UploadTarget;
  id?: string;
  pending?: boolean;
  reused?: boolean;
  snapshotPending?: boolean;
  existing?: boolean;
  duplicate?: boolean;
  rejected?: boolean;
  processing?: 'pending' | 'running' | 'ready' | 'failed' | 'review';
  link?: ReceiptLinkOutcome;
};

export type UploadSession = {
  id: string;
  offset: number;
  size: number;
  chunkSize: number;
  status: 'open' | 'processing' | 'completed' | 'failed' | 'cancelled';
  expiresAt: string;
  result?: UploadResult;
};

export type UploadCompletion = {
  status: 'completed' | 'processing';
  duplicate?: boolean;
  rejected?: boolean;
  result?: UploadResult;
};

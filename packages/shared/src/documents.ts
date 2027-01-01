export type DocumentFolder = {
  id: string;
  parentId: string | null;
  name: string;
  description: string | null;
  canOrganize: boolean;
  /** Published documents directly inside the folder that the member can see. */
  documentCount?: number;
};

export type DocumentItem = {
  id: string;
  folderId: string;
  name: string;
  originalName: string;
  description: string;
  tags: string[];
  mime: string;
  size: number;
  documentDate: string | null;
  /** Optional expiry (passports, IDs, permits, insurance, certificates). */
  expiresOn?: string | null;
  createdAt: string;
  updatedAt: string;
  state: 'published' | 'pending' | 'rejected';
  processing: 'pending' | 'queued' | 'ready' | 'failed';
  pageCount: number | null;
  totalPages?: number | null;
  textStatus?: 'unknown' | 'complete' | 'partial' | 'unavailable';
  favorite: boolean;
  archived: boolean;
  trashed: boolean;
  canOrganize: boolean;
  snippet: string | null;
  sourcePath: string | null;
  /** Logical inbox state, independent from publication, archive and trash. */
  organization?: DocumentOrganization;
  organizedAt?: string | null;
  importBatchId?: string | null;
  /** Main document when this item is an annex; annexes never nest. */
  annexOf?: string | null;
  annexKind?: DocumentAnnexKind | null;
  /** Custom name for the `other` kind. */
  annexLabel?: string | null;
  annexPosition?: number | null;
  /** Name of the main document, only when the member can see it. */
  parentName?: string | null;
  /** Published annexes the member can see. */
  annexCount?: number;
};

export const annexKinds = {
  payment_receipt: 'Justificante de pago',
  bank_proof: 'Comprobante bancario',
  certificate: 'Certificado',
  apostille: 'Apostilla',
  translation: 'Traducción',
  contract_annex: 'Anexo contractual',
  claim: 'Reclamación',
  evidence: 'Evidencia',
  other: 'Otro',
} as const;
export type DocumentAnnexKind = keyof typeof annexKinds;
export const annexKindLabel = (
  item: Pick<DocumentItem, 'annexKind' | 'annexLabel'>,
) =>
  item.annexKind === 'other' && item.annexLabel
    ? item.annexLabel
    : item.annexKind
      ? annexKinds[item.annexKind]
      : '';

/** Chronological criterion used to group and order documents. */
export type DocumentDateCriterion = 'document' | 'added' | 'expiry';
export const dateCriterionLabels: Record<DocumentDateCriterion, string> = {
  document: 'Fecha documental',
  added: 'Fecha de incorporación',
  expiry: 'Fecha de vencimiento',
};
/** Periods are `YYYY-MM`; `none` groups documents without the selected date. */
export type DocumentPeriods = {
  months: { period: string; count: number }[];
  undated: number;
};

export type DocumentOrganization = 'pending' | 'skipped' | 'organized';
export type DocumentOrganizeQueue =
  | 'pending'
  | 'unclassified'
  | 'duplicates'
  | 'undated'
  | 'untagged'
  | 'organized'
  | 'skipped';
/** Overlapping counters: one document can appear in several queues. */
export type DocumentOrganizeSummary = {
  total: number;
  counts: Record<DocumentOrganizeQueue, number>;
  batches: {
    id: string;
    label: string;
    createdAt: string;
    total: number;
    pending: number;
  }[];
};
export type DocumentDuplicate = DocumentItem & { match: 'exact' | 'name' };

export type DocumentPage = {
  items: (DocumentItem & { period?: string })[];
  nextOffset: number | null;
  /** Opaque keyset cursor for the chronological order. */
  nextCursor?: string | null;
};
export type DocumentHistory = {
  action: string;
  actor: string | null;
  effective: string | null;
  createdAt: string;
};

export const relationLabels = {
  related: 'Relacionado',
  apostille: 'Apostilla',
  annex: 'Anexo',
  translation: 'Traducción',
  certificate: 'Certificación',
  complement: 'Documento complementario',
  other: 'Otra relación',
} as const;
export type DocumentRelation = {
  id: string;
  name: string;
  mime: string;
  kind: keyof typeof relationLabels;
  note: string;
  editable: boolean;
};

/** Extensions Documents accepts; the server also checks the content of each file. */
export const documentUploadExtensions = [
  'pdf',
  'jpg',
  'jpeg',
  'png',
  'txt',
  'csv',
  'docx',
  'xlsx',
  'pptx',
  'odt',
  'ods',
  'odp',
] as const;
export const documentFormatsText =
  'PDF, imágenes JPG o PNG, documentos de Word, Excel o PowerPoint (DOCX, XLSX, PPTX), de OpenDocument (ODT, ODS, ODP) y texto TXT o CSV';

/** Message for a file whose type Documents does not accept, or `undefined` when accepted. */
export function unsupportedDocumentMessage(filename: string) {
  const dot = filename.lastIndexOf('.');
  const extension = dot > 0 ? filename.slice(dot + 1).toLowerCase() : '';
  if ((documentUploadExtensions as readonly string[]).includes(extension))
    return undefined;
  const received = extension
    ? `Los archivos .${extension.toUpperCase()}`
    : 'Los archivos sin extensión';
  return `${received} no se admiten. Puedes subir ${documentFormatsText}.`;
}

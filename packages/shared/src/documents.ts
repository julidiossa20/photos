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

export type DocumentPage = { items: DocumentItem[]; nextOffset: number | null };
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

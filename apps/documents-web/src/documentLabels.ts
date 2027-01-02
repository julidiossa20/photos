import type {
  DocumentItem,
  DocumentOrganization,
  DocumentOrganizeQueue,
} from '@photos/shared';

export function format(item: Pick<DocumentItem, 'originalName'>) {
  return item.originalName.split('.').at(-1)?.toUpperCase() ?? 'ARCHIVO';
}

export function sizeLabel(bytes: number) {
  return bytes >= 1024 ** 2
    ? `${(bytes / 1024 ** 2).toLocaleString('es', { maximumFractionDigits: 1 })} MB`
    : `${Math.ceil(bytes / 1024)} KB`;
}

export const organizationLabels: Record<DocumentOrganization, string> = {
  pending: 'Pendiente de organizar',
  skipped: 'Omitido',
  organized: 'Organizado',
};

export const queueLabels: Record<DocumentOrganizeQueue, string> = {
  pending: 'Bandeja de entrada',
  unclassified: 'Sin clasificar',
  duplicates: 'Posibles duplicados',
  undated: 'Sin fecha',
  untagged: 'Sin etiquetas',
  organized: 'Organizados',
  skipped: 'Omitidos',
};

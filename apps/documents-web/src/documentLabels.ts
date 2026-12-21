import type { DocumentItem } from '@photos/shared';

export function format(item: Pick<DocumentItem, 'originalName'>) {
  return item.originalName.split('.').at(-1)?.toUpperCase() ?? 'ARCHIVO';
}

export function sizeLabel(bytes: number) {
  return bytes >= 1024 ** 2
    ? `${(bytes / 1024 ** 2).toLocaleString('es', { maximumFractionDigits: 1 })} MB`
    : `${Math.ceil(bytes / 1024)} KB`;
}

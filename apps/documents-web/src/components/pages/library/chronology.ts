import type { DocumentDateCriterion, DocumentPeriods } from '@photos/shared';

const months = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export const undatedLabels: Record<DocumentDateCriterion, string> = {
  document: 'Sin fecha documental',
  added: 'Sin fecha de incorporación',
  expiry: 'Sin fecha de vencimiento',
};

export function monthName(period: string) {
  return months[Number(period.slice(5, 7)) - 1] ?? period;
}

/** `2027-01` becomes «Enero de 2027»; `none` names the missing date explicitly. */
export function periodLabel(period: string, criterion: DocumentDateCriterion) {
  if (period === 'none') return undatedLabels[criterion];
  return `${monthName(period)} de ${period.slice(0, 4)}`;
}

export type TimelineYear = {
  year: string;
  count: number;
  months: { period: string; count: number }[];
};

export function timelineYears(periods: DocumentPeriods | undefined) {
  const years: TimelineYear[] = [];
  for (const month of periods?.months ?? []) {
    const year = month.period.slice(0, 4);
    let entry = years.at(-1);
    if (entry?.year !== year) {
      entry = { year, count: 0, months: [] };
      years.push(entry);
    }
    entry.count += month.count;
    entry.months.push(month);
  }
  return years;
}

export function periodCount(
  periods: DocumentPeriods | undefined,
  period: string,
) {
  if (!periods) return undefined;
  if (period === 'none') return periods.undated;
  return periods.months.find((month) => month.period === period)?.count;
}

export const countLabel = (count: number) =>
  count === 1 ? '1 archivo' : `${count.toLocaleString('es')} archivos`;

/** Date-only values are formatted from their parts so no time zone shifts the day. */
export function shortDate(value: string | null | undefined) {
  if (!value) return '';
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = day
    ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]))
    : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('es', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function relevantDate(
  item: {
    documentDate?: string | null;
    createdAt: string;
    expiresOn?: string | null;
  },
  criterion: DocumentDateCriterion,
) {
  return criterion === 'added'
    ? item.createdAt
    : criterion === 'expiry'
      ? item.expiresOn
      : item.documentDate;
}

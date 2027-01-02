import { monthLength, offset, shiftMonth, weekStart } from './homePresentation';

export type MealView = 'day' | 'week' | 'fortnight' | 'month';
export type Period = { start: string; end: string };

export const mealViews: readonly (readonly [MealView, string])[] = [
  ['day', 'Día'],
  ['week', 'Semana'],
  ['fortnight', 'Quincena'],
  ['month', 'Mes'],
];

export const isMealView = (value: unknown): value is MealView =>
  mealViews.some(([key]) => key === value);

const at = (date: string) => new Date(`${date}T12:00:00Z`);
const monthStart = (date: string) => `${date.slice(0, 7)}-01`;
const monthEnd = (date: string) =>
  `${date.slice(0, 7)}-${String(monthLength(date.slice(0, 7))).padStart(2, '0')}`;

/** Inclusive date range of the period that contains `anchor`. */
export function periodRange(view: MealView, anchor: string): Period {
  if (view === 'day') return { start: anchor, end: anchor };
  if (view === 'week') {
    const start = weekStart(anchor);
    return { start, end: offset(start, 6) };
  }
  if (view === 'month')
    return { start: monthStart(anchor), end: monthEnd(anchor) };
  return Number(anchor.slice(8)) <= 15
    ? { start: monthStart(anchor), end: `${anchor.slice(0, 7)}-15` }
    : { start: `${anchor.slice(0, 7)}-16`, end: monthEnd(anchor) };
}

/** Moves to the previous or next period and returns its anchor date. */
export function shiftPeriod(view: MealView, anchor: string, step: -1 | 1) {
  if (view === 'day') return offset(anchor, step);
  if (view === 'week') return offset(anchor, step * 7);
  if (view === 'month') {
    const month = shiftMonth(anchor.slice(0, 7), step);
    const day = Math.min(Number(anchor.slice(8)), monthLength(month));
    return `${month}-${String(day).padStart(2, '0')}`;
  }
  const first = Number(anchor.slice(8)) <= 15;
  if (step === 1)
    return first
      ? `${anchor.slice(0, 7)}-16`
      : `${shiftMonth(anchor.slice(0, 7), 1)}-01`;
  return first
    ? `${shiftMonth(anchor.slice(0, 7), -1)}-16`
    : monthStart(anchor);
}

/** Start of the following period, used as the default copy destination. */
export const nextPeriodStart = (view: MealView, anchor: string) =>
  periodRange(view, shiftPeriod(view, anchor, 1)).start;

export const daysBetween = ({ start, end }: Period) =>
  Math.round((at(end).getTime() - at(start).getTime()) / 86_400_000);

export function periodDays(period: Period) {
  return Array.from({ length: daysBetween(period) + 1 }, (_, index) =>
    offset(period.start, index),
  );
}

const longDay = new Intl.DateTimeFormat('es', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const dayMonth = new Intl.DateTimeFormat('es', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const monthYear = new Intl.DateTimeFormat('es', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const capitalize = (value: string) =>
  value.charAt(0).toLocaleUpperCase('es') + value.slice(1);

/** Human description of a date range, e.g. «Del 1 al 15 de marzo de 2028». */
export function rangeLabel({ start, end }: Period) {
  if (start === end) return capitalize(longDay.format(at(start)));
  if (start === monthStart(start) && end === monthEnd(start))
    return capitalize(monthYear.format(at(start)));
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const from = dayMonth.format(at(start));
  const to = dayMonth.format(at(end));
  return sameYear
    ? `Del ${from} al ${to} de ${end.slice(0, 4)}`
    : `Del ${from} de ${start.slice(0, 4)} al ${to} de ${end.slice(0, 4)}`;
}

export function periodTitle(view: MealView, anchor: string) {
  const range = periodRange(view, anchor);
  if (view === 'week') return `Semana: ${rangeLabel(range).toLowerCase()}`;
  if (view === 'fortnight')
    return `${Number(range.start.slice(8)) === 1 ? 'Primera' : 'Segunda'} quincena de ${monthYear.format(at(range.start))}`;
  return rangeLabel(range);
}

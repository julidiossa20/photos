import { mealSlots } from '../RecordForm';

export const slot = (value: unknown) =>
  mealSlots[value as keyof typeof mealSlots] ?? 'Comida';
export const text = (value: unknown) =>
  typeof value === 'string' ? value : '';
export const smallDate = (value: unknown) => text(value).slice(0, 10);
export const contextEvent = 'photos-family-context-change';
export const offset = (date: string, days: number) => {
  const axis = new Date(`${date}T12:00:00Z`);
  axis.setUTCDate(axis.getUTCDate() + days);
  return axis.toISOString().slice(0, 10);
};
export const weekStart = (date: string) => {
  const axis = new Date(`${date}T12:00:00Z`);
  const weekday = axis.getUTCDay();
  return offset(date, weekday === 0 ? -6 : 1 - weekday);
};
export const shiftMonth = (month: string, count: number) => {
  const axis = new Date(`${month}-01T12:00:00Z`);
  axis.setUTCMonth(axis.getUTCMonth() + count);
  return axis.toISOString().slice(0, 7);
};
export const monthLength = (month: string) =>
  new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  ).getUTCDate();

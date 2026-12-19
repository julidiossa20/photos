import { createApi } from '@photos/api-client';
import { API_PREFIX } from '@photos/shared';
import type { Group } from './RecordForm';

export const api = createApi({ baseUrl: API_PREFIX, auth: { kind: 'web' } });
export type Item = { id: string; [key: string]: unknown };
export type Data = Record<Group, Item[]>;
export type Snapshot = {
  data: Data;
  summary: { month: string; income: string; expenses: string }[];
  byCategory: { category_id: string | null; name: string; amount: string }[];
  goalTotals: { goal_id: string; amount: string }[];
  currency: string;
  nextOffsets: Partial<Record<Group, number>>;
  attention?: {
    pending: number;
    overdue: number;
    upcoming: number;
    shopping: number;
    available: string | null;
  };
};
export function withLists(
  snapshot: Omit<Snapshot, 'data'> & { data: Partial<Data> },
): Snapshot {
  return {
    ...snapshot,
    data: {
      recipes: [],
      meals: [],
      shopping_lists: [],
      shopping_items: [],
      categories: [],
      movements: [],
      bills: [],
      budgets: [],
      goals: [],
      contributions: [],
      events: [],
      ...snapshot.data,
    },
  };
}
export const message = (cause: unknown) =>
  cause instanceof Error ? cause.message : 'La operación no pudo completarse.';
export const today = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10);
export const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});
export const cents = (value: unknown) =>
  BigInt(typeof value === 'string' ? value : 0);
export function money(value: bigint, currency: string) {
  const absolute = value < 0n ? -value : value;
  const integer = absolute / 100n;
  const signed = value < 0n ? (integer === 0n ? -0 : -integer) : integer;
  return new Intl.NumberFormat('es', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .formatToParts(signed)
    .map((part) =>
      part.type === 'fraction'
        ? (absolute % 100n).toString().padStart(2, '0')
        : part.value,
    )
    .join('');
}

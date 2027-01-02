import { createApi } from '@photos/api-client';
import { apiClientOptions } from '@photos/native';
import { API_PREFIX } from '@photos/shared';
import { inputErrorMessage } from '@photos/ui/useFormErrors';
import type { Group } from './RecordForm';

export const api = createApi(await apiClientOptions(API_PREFIX));
export type Item = { id: string; [key: string]: unknown };
export type Data = Record<Group, Item[]>;
export type Snapshot = {
  data: Data;
  summary: {
    month: string;
    currency: string;
    income: string;
    expenses: string;
  }[];
  byCategory: {
    category_id: string | null;
    name: string;
    amount: string;
    currency: string;
    country: string;
  }[];
  available: { currency: string; amount: string }[];
  balances: { currency: string; amount: string }[];
  summaryByCountry?: {
    country: string;
    currency: string;
    income: string;
    expenses: string;
  }[];
  availableByCountry?: { country: string; currency: string; amount: string }[];
  balancesByCountry?: { country: string; currency: string; amount: string }[];
  goalTotals: { goal_id: string; amount: string }[];
  currency: string;
  nextOffsets: Partial<Record<Group, number>>;
  attention?: {
    pending: number;
    overdue: number;
    upcoming: number;
    open_debts: number;
    shopping: number;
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
      accounts: [],
      debts: [],
      transfers: [],
      debt_payments: [],
      ...snapshot.data,
    },
  };
}
export const message = (cause: unknown) =>
  inputErrorMessage(cause) ??
  (cause instanceof Error
    ? cause.message
    : 'La operación no pudo completarse.');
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
export const countryNames = {
  CO: 'Colombia',
  ES: 'España',
  OTHER: 'Otro país',
} as const;
export function itemCurrency(
  item: Partial<Item> | undefined,
  fallback: string,
) {
  return typeof item?.currency === 'string' ? item.currency : fallback;
}
export function minorUnits(
  value: string,
  mode: 'positive' | 'zero' | 'signed' = 'positive',
) {
  const match = /^(-?)(\d{1,13})(?:[,.](\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error('Introduce un importe con hasta dos decimales.');
  const result =
    (BigInt(match[2] ?? '0') * 100n + BigInt((match[3] ?? '').padEnd(2, '0'))) *
    (match[1] ? -1n : 1n);
  if (mode === 'positive' && result <= 0n)
    throw new Error('El importe debe ser mayor que cero.');
  if (mode === 'zero' && result < 0n)
    throw new Error('El importe no puede ser negativo.');
  return result.toString();
}
export function decimal(value: unknown) {
  if (typeof value !== 'string') return '';
  const absolute = (value.startsWith('-') ? value.slice(1) : value)
    .padStart(3, '0')
    .replace(/(..)$/, '.$1');
  return value.startsWith('-') ? `-${absolute}` : absolute;
}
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

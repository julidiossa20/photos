import { shoppingUnits } from '@photos/shared';
import type { Item } from '../client';

// Home records are loose `Item`s, so only the quantity and unit keys are read.
type Amount = Record<string, unknown>;
const pattern = /^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/;
const clean = (value: unknown) =>
  typeof value === 'string' ? value.trim().toLocaleLowerCase('es') : '';
const number = (value: unknown) =>
  value === null || value === undefined || value === ''
    ? undefined
    : Number(String(value).replace(',', '.'));
const base = (unit: unknown) => {
  const source = clean(unit);
  return (
    shoppingUnits.find((entry) => entry.source === source) ?? {
      unit: source,
      factor: 1,
    }
  );
};

/** Normalises a quantity typed by a person into the API format, or returns undefined when it is invalid. */
export function quantityInput(value: string): string | null | undefined {
  const normalized = value.trim().replace(',', '.');
  if (!normalized) return null;
  return pattern.test(normalized) ? normalized : undefined;
}

export const sameProduct = (left: unknown, right: unknown) =>
  clean(left) !== '' && clean(left) === clean(right);

/**
 * Adds a new amount to an existing pending item. Returns undefined when the
 * units cannot be added (for example kilos and units), so both stay separate.
 */
export function mergeAmounts(
  existing: Amount,
  added: Amount,
): { quantity: string | null; unit: string } | undefined {
  const left = number(existing.quantity);
  const right = number(added.quantity);
  const leftUnit = typeof existing.unit === 'string' ? existing.unit : '';
  const rightUnit = typeof added.unit === 'string' ? added.unit : '';
  if (left === undefined || right === undefined) {
    const known = left === undefined ? added : existing;
    const unknownUnit = left === undefined ? leftUnit : rightUnit;
    const knownUnit = left === undefined ? rightUnit : leftUnit;
    if (clean(unknownUnit) && base(unknownUnit).unit !== base(knownUnit).unit)
      return undefined;
    const quantity = number(known.quantity);
    return {
      quantity: quantity === undefined ? null : String(known.quantity),
      unit: knownUnit || unknownUnit,
    };
  }
  const from = base(leftUnit);
  const to = base(rightUnit);
  if (from.unit !== to.unit) return undefined;
  const total =
    Math.round(
      ((left * from.factor + right * to.factor) / from.factor) * 1000,
    ) / 1000;
  const quantity = total.toFixed(3).replace(/\.?0+$/, '');
  return pattern.test(quantity) ? { quantity, unit: leftUnit } : undefined;
}

/** Full PATCH body for a shopping item, keeping its stored values. */
export const shoppingItemBody = (item: Item, changes: Partial<Item>) => ({
  list_id: item.list_id,
  name: item.name,
  quantity: item.quantity === null ? null : String(item.quantity),
  unit: item.unit ?? '',
  category: item.category ?? '',
  bought: Boolean(item.bought),
  ...changes,
});

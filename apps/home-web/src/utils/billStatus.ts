import type { StatusTone } from '@photos/ui/StatusBadge';
import { today } from '../client';

export type BillStatus =
  | 'cancelled'
  | 'paid'
  | 'overdue'
  | 'payable'
  | 'awaiting';

export const billStatusLabels: Record<BillStatus, string> = {
  cancelled: 'Cancelada',
  paid: 'Pagada',
  overdue: 'Vencida',
  payable: 'Pendiente de pago',
  awaiting: 'Pendiente de recibir',
};

export const billStatusTones: Record<BillStatus, StatusTone> = {
  cancelled: 'neutral',
  paid: 'success',
  overdue: 'danger',
  payable: 'warning',
  awaiting: 'info',
};

/**
 * What goes where the amount would be. An unknown amount is never shown as
 * zero: future periods not yet received are a forecast and the rest have no amount.
 */
export function billAmountState(
  bill: Record<string, unknown>,
): 'amount' | 'forecast' | 'missing' {
  if (bill.amount != null && bill.amount !== '') return 'amount';
  if (
    !bill.cancelled &&
    !bill.paid &&
    !bill.received &&
    String(bill.due ?? '').slice(0, 10) > today()
  )
    return 'forecast';
  return 'missing';
}

/** Month and year of the billed period, or of the due date when the period is unknown. */
export function billPeriodLabel(bill: Record<string, unknown>) {
  const period = String(bill.period ?? '').trim();
  const month = /^\d{4}-\d{2}/.test(period)
    ? period.slice(0, 7)
    : period
      ? ''
      : String(bill.due ?? '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) return period;
  const name = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('es', {
    month: 'long',
    timeZone: 'UTC',
  });
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${month.slice(0, 4)}`;
}

/** Single source for bill states: an unknown amount keeps the bill "awaiting", never zero. */
export function billStatus(bill: Record<string, unknown>): BillStatus {
  if (bill.cancelled) return 'cancelled';
  if (bill.paid) return 'paid';
  if (String(bill.due ?? '').slice(0, 10) < today()) return 'overdue';
  if (bill.received || bill.amount != null) return 'payable';
  return 'awaiting';
}

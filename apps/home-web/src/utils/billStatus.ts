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

/** Single source for bill states: an unknown amount keeps the bill "awaiting", never zero. */
export function billStatus(bill: Record<string, unknown>): BillStatus {
  if (bill.cancelled) return 'cancelled';
  if (bill.paid) return 'paid';
  if (String(bill.due ?? '').slice(0, 10) < today()) return 'overdue';
  if (bill.received || bill.amount != null) return 'payable';
  return 'awaiting';
}

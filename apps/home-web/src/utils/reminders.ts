import type { Item } from '../client';
import { recordName } from '../RecordForm';
import { billStatus } from './billStatus';

export type Reminder = {
  key: string;
  category: 'bills' | 'documents' | 'calendar';
  title: string;
  body: string;
  /** Epoch milliseconds in the device time zone. */
  at: number;
};

export type ReminderDocument = { id: string; name: string; expiresOn: string };

const reminderHour = 9;
const horizonDays = 62;
const defaultBillNotice = 3;
/** Android limits pending alarms; the nearest ones are kept. */
export const reminderLimit = 64;

const dayFormat = new Intl.DateTimeFormat('es', {
  day: 'numeric',
  month: 'short',
});

function at(day: string, daysBefore = 0, hour = reminderHour) {
  const [year, month, date] = day.slice(0, 10).split('-').map(Number);
  return new Date(
    year ?? 1970,
    (month ?? 1) - 1,
    (date ?? 1) - daysBefore,
    hour,
  ).getTime();
}

function shortDay(day: string) {
  return dayFormat.format(new Date(at(day)));
}

/**
 * Builds the complete reminder set from data Home already loads. Keys are
 * stable per record, so paying, editing or deleting a record replaces or
 * cancels its reminders on the next sync. Titles and bodies never include
 * amounts: they may appear on a lock screen.
 */
export function buildReminders({
  bills,
  events,
  documents = [],
  now = Date.now(),
}: {
  bills: readonly Item[];
  events: readonly Item[];
  documents?: readonly ReminderDocument[];
  now?: number;
}): Reminder[] {
  const horizon = now + horizonDays * 86_400_000;
  const reminders: Reminder[] = [];
  const add = (reminder: Reminder) => {
    if (reminder.at > now && reminder.at <= horizon) reminders.push(reminder);
  };
  for (const bill of bills) {
    const status = billStatus(bill);
    const due = String(bill.due ?? '');
    if (!/^\d{4}-\d{2}-\d{2}/.test(due)) continue;
    if (status === 'paid' || status === 'cancelled') continue;
    const name = recordName(bill) || 'Factura';
    if (status === 'overdue') {
      const today = new Date(now);
      const next = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate() + (today.getHours() >= reminderHour ? 1 : 0),
        reminderHour,
      ).getTime();
      add({
        key: `bill:${bill.id}:overdue`,
        category: 'bills',
        title: 'Factura vencida',
        body: `${name} venció el ${shortDay(due)}.`,
        at: next,
      });
      continue;
    }
    const notice =
      typeof bill.reminder_days === 'number'
        ? bill.reminder_days
        : defaultBillNotice;
    if (notice > 0)
      add({
        key: `bill:${bill.id}:notice`,
        category: 'bills',
        title: 'Factura próxima a vencer',
        body: `${name} vence el ${shortDay(due)}.`,
        at: at(due, notice),
      });
    add({
      key: `bill:${bill.id}:due`,
      category: 'bills',
      title: 'Factura vence hoy',
      body: `${name} vence hoy.`,
      at: at(due),
    });
  }
  for (const event of events) {
    const day = String(event.day ?? '');
    if (!/^\d{4}-\d{2}-\d{2}/.test(day)) continue;
    add({
      key: `event:${event.id}`,
      category: 'calendar',
      title: 'Evento de hoy',
      body: recordName(event) || 'Tienes un evento hoy.',
      at: at(day, 0, 8),
    });
  }
  for (const document of documents) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(document.expiresOn)) continue;
    add({
      key: `document:${document.id}:expiry`,
      category: 'documents',
      title: 'Documento vence hoy',
      body: `${document.name} vence hoy.`,
      at: at(document.expiresOn),
    });
  }
  return dedupeReminders(reminders);
}

/**
 * One reminder per key (the earliest wins), nearest first, within the limit.
 * The device diffs by key, so a repeated key would otherwise replace itself.
 */
export function dedupeReminders(reminders: readonly Reminder[]): Reminder[] {
  const unique = new Map<string, Reminder>();
  for (const reminder of reminders) {
    const previous = unique.get(reminder.key);
    if (!previous || reminder.at < previous.at)
      unique.set(reminder.key, reminder);
  }
  return [...unique.values()]
    .sort((a, b) => a.at - b.at || a.key.localeCompare(b.key))
    .slice(0, reminderLimit);
}

/**
 * The phone reads the server feed itself. The web-built set is only a fallback
 * for servers without the feed or app versions without background sync;
 * network failures keep the reminders already scheduled.
 */
export function shouldUseWebReminders(code: string | undefined) {
  return code === undefined || code === 'not_found' || code === 'unavailable';
}

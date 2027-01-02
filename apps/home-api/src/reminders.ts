import { createHash } from 'node:crypto';
import type { Router } from 'express';
import { z } from 'zod';
import { remainingSql } from './finance.js';
import { day } from './schemas.js';
import { type HomeServices, shiftDay } from './service.js';

export type ReminderKind =
  | 'bill_notice'
  | 'bill_due'
  | 'bill_overdue'
  | 'debt_due'
  | 'event'
  | 'document_expiry';

export type ReminderFeedItem = {
  /** Stable per record and reminder type, so devices replace or cancel it. */
  id: string;
  kind: ReminderKind;
  category: 'bills' | 'calendar' | 'documents';
  title: string;
  body: string;
  /** Local wall-clock time without offset (YYYY-MM-DDTHH:mm) in the device time zone. */
  fireAt: string;
  /** When fireAt has passed, the device moves it to the same time on a later day. */
  rollForward?: true;
};

export type ReminderFeed = {
  version: string;
  today: string;
  days: number;
  items: ReminderFeedItem[];
};

export type ReminderSources = {
  bills: readonly {
    id: string;
    name: string;
    due: string;
    reminderDays: number | null;
  }[];
  debts: readonly { id: string; name: string; due: string }[];
  events: readonly { id: string; title: string; day: string }[];
  documents: readonly { id: string; name: string; expiresOn: string }[];
};

export const reminderFeedQuery = z.strictObject({
  today: day.optional(),
  days: z.coerce.number().int().min(1).max(120).default(62),
});

/** Android keeps a limited number of alarms; the nearest reminders win. */
export const reminderFeedLimit = 64;
const defaultBillNotice = 3;
const maxBillNotice = 365;
const reminderHour = '09:00';
const eventHour = '08:00';

const dayFormat = new Intl.DateTimeFormat('es', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const shortDay = (value: string) =>
  dayFormat.format(new Date(`${value}T12:00:00Z`));
const label = (value: string | null | undefined, fallback: string) =>
  String(value ?? '')
    .trim()
    .slice(0, 160) || fallback;

/**
 * Builds the upcoming reminders from Home and Documents rows. Texts never
 * include amounts; devices also hide them on the lock screen. The version is a
 * hash of the items, so a device can tell whether anything changed.
 */
export function buildReminderFeed(
  sources: ReminderSources,
  today: string,
  days: number,
): ReminderFeed {
  const end = shiftDay(today, days);
  const items: ReminderFeedItem[] = [];
  const add = (item: ReminderFeedItem) => {
    const date = item.fireAt.slice(0, 10);
    if (date >= today && date < end) items.push(item);
  };
  for (const bill of sources.bills) {
    const due = bill.due.slice(0, 10);
    const name = label(bill.name, 'Factura');
    if (due < today) {
      add({
        id: `bill:${bill.id}:overdue`,
        kind: 'bill_overdue',
        category: 'bills',
        title: 'Factura vencida',
        body: `${name} venció el ${shortDay(due)}.`,
        fireAt: `${today}T${reminderHour}`,
        rollForward: true,
      });
      continue;
    }
    const notice = Math.min(
      bill.reminderDays ?? defaultBillNotice,
      maxBillNotice,
    );
    if (notice > 0)
      add({
        id: `bill:${bill.id}:notice`,
        kind: 'bill_notice',
        category: 'bills',
        title: 'Factura próxima a vencer',
        body: `${name} vence el ${shortDay(due)}.`,
        fireAt: `${shiftDay(due, -notice)}T${reminderHour}`,
      });
    add({
      id: `bill:${bill.id}:due`,
      kind: 'bill_due',
      category: 'bills',
      title: 'Factura vence hoy',
      body: `${name} vence hoy.`,
      fireAt: `${due}T${reminderHour}`,
    });
  }
  for (const debt of sources.debts)
    add({
      id: `debt:${debt.id}:due`,
      kind: 'debt_due',
      category: 'bills',
      title: 'Pago de deuda hoy',
      body: `${label(debt.name, 'Deuda')} vence hoy.`,
      fireAt: `${debt.due.slice(0, 10)}T${reminderHour}`,
    });
  for (const event of sources.events)
    add({
      id: `event:${event.id}`,
      kind: 'event',
      category: 'calendar',
      title: 'Evento de hoy',
      body: label(event.title, 'Tienes un evento hoy.'),
      fireAt: `${event.day.slice(0, 10)}T${eventHour}`,
    });
  for (const document of sources.documents)
    add({
      id: `document:${document.id}:expiry`,
      kind: 'document_expiry',
      category: 'documents',
      title: 'Documento vence hoy',
      body: `${label(document.name, 'Un documento')} vence hoy.`,
      fireAt: `${document.expiresOn.slice(0, 10)}T${reminderHour}`,
    });
  const unique = new Map<string, ReminderFeedItem>();
  for (const item of items) if (!unique.has(item.id)) unique.set(item.id, item);
  const sorted = [...unique.values()]
    .sort((a, b) =>
      a.fireAt === b.fireAt
        ? a.id.localeCompare(b.id)
        : a.fireAt.localeCompare(b.fireAt),
    )
    .slice(0, reminderFeedLimit);
  const version = createHash('sha256')
    .update(JSON.stringify(sorted))
    .digest('hex');
  return { version, today, days, items: sorted };
}

/**
 * Read-only feed for the Android background sync. Access comes from the Home
 * application; document expiries are added only with Documents access.
 */
export function registerReminders(
  router: Router,
  { db, scope, parse }: HomeServices,
) {
  router.get('/reminders', async (req, res) => {
    const query = parse(reminderFeedQuery, req.query);
    const today = query.today ?? new Date().toISOString().slice(0, 10);
    const sources = await db.transaction(
      'REPEATABLE READ',
      async (manager): Promise<ReminderSources> => {
        const { owner, applications } = scope();
        // Bill notices can start up to a year before the due date.
        const bills = await manager.query(
          `SELECT id::text,name,due::text AS due,reminder_days AS "reminderDays"
          FROM home.bills WHERE owner_id=$1 AND deleted_at IS NULL AND NOT cancelled AND paid IS NULL
          AND due IS NOT NULL AND due < $2::date + $3::int + ${maxBillNotice}
          ORDER BY due,id LIMIT 500`,
          [owner, today, query.days],
        );
        const debts = await manager.query(
          `SELECT id::text,name,due::text AS due FROM home.debts item
          WHERE owner_id=$1 AND deleted_at IS NULL AND due >= $2::date AND due < $2::date + $3::int
          AND (${remainingSql})>0 ORDER BY due,id LIMIT 500`,
          [owner, today, query.days],
        );
        const events = await manager.query(
          `SELECT id::text,title,day::text AS day FROM home.events
          WHERE owner_id=$1 AND deleted_at IS NULL AND day >= $2::date AND day < $2::date + $3::int
          ORDER BY day,id LIMIT 500`,
          [owner, today, query.days],
        );
        const documents = applications.includes('documents')
          ? await manager.query(
              `SELECT id::text,name,expires_on::text AS "expiresOn" FROM family_scope.documents
              WHERE state='published' AND trashed_at IS NULL AND archived_at IS NULL AND annex_of IS NULL
              AND expires_on >= $1::date AND expires_on < $1::date + $2::int
              ORDER BY expires_on,id LIMIT 500`,
              [today, query.days],
            )
          : [];
        return { bills, debts, events, documents };
      },
    );
    res.json(buildReminderFeed(sources, today, query.days));
  });
}

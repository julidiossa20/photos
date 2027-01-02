// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildReminders,
  dedupeReminders,
  shouldUseWebReminders,
} from './reminders';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2027, 0, 10, 12, 0));
});
afterEach(() => vi.useRealTimers());

const now = () => Date.now();

describe('buildReminders', () => {
  it('uses stable keys per record and never shows amounts', () => {
    const reminders = buildReminders({
      bills: [
        {
          id: 'b1',
          name: 'Luz',
          due: '2027-01-20',
          amount: '12345',
          reminder_days: 2,
        },
      ],
      events: [{ id: 'e1', title: 'Dentista', day: '2027-01-15' }],
      documents: [{ id: 'd1', name: 'Pasaporte', expiresOn: '2027-02-01' }],
      now: now(),
    });
    expect(reminders.map((reminder) => reminder.key)).toEqual([
      'event:e1',
      'bill:b1:notice',
      'bill:b1:due',
      'document:d1:expiry',
    ]);
    for (const reminder of reminders)
      expect(`${reminder.title} ${reminder.body}`).not.toMatch(/123|\$|€/);
    expect(reminders[1]?.at).toBe(new Date(2027, 0, 18, 9).getTime());
  });

  it('skips paid and cancelled bills so their reminders are cancelled', () => {
    expect(
      buildReminders({
        bills: [
          { id: 'paid', due: '2027-01-20', paid: '2027-01-09' },
          { id: 'cancelled', due: '2027-01-20', cancelled: true },
        ],
        events: [],
        now: now(),
      }),
    ).toEqual([]);
  });

  it('reminds overdue bills the next morning and ignores past events', () => {
    const reminders = buildReminders({
      bills: [{ id: 'late', name: 'Agua', due: '2027-01-05' }],
      events: [{ id: 'old', title: 'Pasado', day: '2027-01-01' }],
      now: now(),
    });
    expect(reminders).toEqual([
      expect.objectContaining({
        key: 'bill:late:overdue',
        at: new Date(2027, 0, 11, 9).getTime(),
      }),
    ]);
  });
});

describe('dedupeReminders', () => {
  it('keeps one reminder per key, the earliest, nearest first', () => {
    const base = { category: 'bills' as const, title: 'Factura', body: 'Luz' };
    expect(
      dedupeReminders([
        { ...base, key: 'bill:b:due', at: 30 },
        { ...base, key: 'event:e', at: 20 },
        { ...base, key: 'bill:b:due', at: 10 },
      ]).map(({ key, at }) => [key, at]),
    ).toEqual([
      ['bill:b:due', 10],
      ['event:e', 20],
    ]);
  });

  it('builds the web set only when the phone cannot read the feed', () => {
    expect(shouldUseWebReminders('not_found')).toBe(true);
    expect(shouldUseWebReminders(undefined)).toBe(true);
    expect(shouldUseWebReminders('network')).toBe(false);
    expect(shouldUseWebReminders('auth')).toBe(false);
  });
});

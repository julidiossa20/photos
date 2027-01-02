import { randomBytes } from 'node:crypto';
import { buildReminderFeed } from '@photos/home-api';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config/env.js';
import { makeDataSource } from '../src/database/data-source.js';

const sources = {
  bills: [
    { id: 'b-soon', name: 'Luz', due: '2027-01-20', reminderDays: 2 },
    { id: 'b-late', name: 'Agua', due: '2027-01-05', reminderDays: null },
    { id: 'b-none', name: 'Gas', due: '2027-01-12', reminderDays: 0 },
  ],
  debts: [{ id: 'd1', name: 'Préstamo', due: '2027-01-15' }],
  events: [{ id: 'e1', title: 'Dentista', day: '2027-01-11' }],
  documents: [{ id: 'doc1', name: 'Pasaporte', expiresOn: '2027-02-01' }],
};

describe('feed de recordatorios de Home', () => {
  it('genera ids estables, horas locales y textos sin importes', () => {
    const feed = buildReminderFeed(sources, '2027-01-10', 62);
    expect(feed.items.map((item) => [item.id, item.fireAt])).toEqual([
      ['bill:b-late:overdue', '2027-01-10T09:00'],
      ['event:e1', '2027-01-11T08:00'],
      ['bill:b-none:due', '2027-01-12T09:00'],
      ['debt:d1:due', '2027-01-15T09:00'],
      ['bill:b-soon:notice', '2027-01-18T09:00'],
      ['bill:b-soon:due', '2027-01-20T09:00'],
      ['document:doc1:expiry', '2027-02-01T09:00'],
    ]);
    expect(feed.items[0]).toMatchObject({
      kind: 'bill_overdue',
      category: 'bills',
      rollForward: true,
    });
    expect(feed.items.filter((item) => item.rollForward)).toHaveLength(1);
    for (const item of feed.items)
      expect(`${item.title} ${item.body}`).not.toMatch(/\d{3,}|\$|€/);
    expect(feed.version).toMatch(/^[0-9a-f]{64}$/);
  });

  it('mantiene la versión con los mismos datos y la cambia al pagar', () => {
    const first = buildReminderFeed(sources, '2027-01-10', 62);
    const again = buildReminderFeed(
      { ...sources, bills: [...sources.bills].reverse() },
      '2027-01-10',
      62,
    );
    expect(again).toEqual(first);
    const paid = buildReminderFeed(
      {
        ...sources,
        bills: sources.bills.filter((bill) => bill.id !== 'b-soon'),
      },
      '2027-01-10',
      62,
    );
    expect(paid.version).not.toBe(first.version);
    expect(paid.items.map((item) => item.id)).not.toContain('bill:b-soon:due');
  });

  it('respeta el horizonte y el límite de avisos', () => {
    const feed = buildReminderFeed(sources, '2027-01-10', 5);
    expect(feed.items.map((item) => item.id)).toEqual([
      'bill:b-late:overdue',
      'event:e1',
      'bill:b-none:due',
    ]);
    const many = buildReminderFeed(
      {
        bills: [],
        debts: [],
        documents: [],
        events: Array.from({ length: 80 }, (_, index) => ({
          id: `e${String(index).padStart(2, '0')}`,
          title: 'Evento',
          day: '2027-01-11',
        })),
      },
      '2027-01-10',
      62,
    );
    expect(many.items).toHaveLength(64);
  });

  it('exige sesión', async () => {
    const config = readConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/photos_test',
      JWT_SECRET: randomBytes(32).toString('base64url'),
      WEB_ORIGINS: 'http://localhost:5173',
      LOG_LEVEL: 'silent',
    });
    const { app } = createApp(config, makeDataSource(config));
    await request(app).get('/api/v1/home/reminders').expect(401);
    await request(app)
      .get('/api/v1/home/reminders')
      .set('Authorization', 'Bearer invalid')
      .expect(401);
  });
});

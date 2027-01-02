import {
  inRecurringRange,
  isMonthDay,
  type PresentationSearch,
  presentationMatchQuerySchema,
  presentationSchema,
  recurringOccurrence,
} from '@photos/shared';
import express from 'express';
import pino from 'pino';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../src/middlewares/error-handler.js';
import { presentationSearchSql } from '../src/modules/media/presentation-search.js';
import {
  isShowing,
  mountPresentations,
} from '../src/modules/media/presentations.js';
import { assessPhoto } from '../src/modules/processing/photo-hash.js';
import type { StorageSettings } from '../src/modules/storage/volume.js';

const meeting = presentationSchema.parse({
  id: '11111111-1111-4111-a111-111111111111',
  normal: false,
  name: 'Reunión',
  description: '',
  enabled: true,
  schedule: 'annual',
  start: '2025-12-24T18:00',
  end: '2026-01-02T09:00',
  zone: 'America/Bogota',
  priority: 2,
  seconds: 5,
  transition: 'fade',
  count: 10,
  order: 'recent',
  criterion: 'all',
  year: 2026,
  from: '2026-01-01',
  to: '2026-12-31',
  collection: null,
  approved: ['22222222-2222-4222-a222-222222222222'],
});
describe('Recuerdos familiares', () => {
  it('repite el intervalo de fin de año en la hora local y excluye el último minuto', () => {
    expect(isShowing(meeting, new Date('2029-12-24T22:59Z'))).toBe(false);
    expect(isShowing(meeting, new Date('2029-12-24T23:00Z'))).toBe(true);
    expect(isShowing(meeting, new Date('2030-01-02T13:59Z'))).toBe(true);
    expect(isShowing(meeting, new Date('2030-01-02T14:00Z'))).toBe(false);
  });
  it('una fecha única no se repite y una presentación desactivada nunca se publica', () => {
    const now = new Date('2027-01-01T04:00Z');
    expect(isShowing({ ...meeting, schedule: 'once' }, now)).toBe(false);
    expect(
      isShowing({ ...meeting, schedule: 'now', enabled: false }, now),
    ).toBe(false);
    expect(isShowing({ ...meeting, schedule: 'now' }, now)).toBe(true);
  });
  it('rechaza zonas inválidas, selecciones dobles y publicaciones vacías', () => {
    for (const patch of [
      { zone: 'zona/desconocida' },
      { approved: [] },
      { approved: [...meeting.approved, ...meeting.approved] },
      { normal: true },
      { start: meeting.end },
    ]) {
      expect(
        presentationSchema.safeParse({ ...meeting, ...patch }).success,
      ).toBe(false);
    }
  });
  it('estima el detalle y la exposición sobre miniaturas en escala de grises', () => {
    const flat = Buffer.alloc(96 * 96, 128);
    const texture = Buffer.from(flat.map((_, i) => (i % 2 === 0 ? 90 : 160)));
    expect(assessPhoto(flat).focus).toBe(0);
    expect(assessPhoto(texture).focus).toBeGreaterThan(assessPhoto(flat).focus);
    expect(assessPhoto(Buffer.alloc(96 * 96, 255)).exposure).toBe(0);
  });
});

describe('Rangos anuales del asistente de presentaciones', () => {
  it('valida días y meses, incluido el 29 de febrero', () => {
    expect(isMonthDay('02-29')).toBe(true);
    expect(isMonthDay('12-31')).toBe(true);
    for (const value of ['02-30', '04-31', '13-01', '00-10', '1-05', '12-1'])
      expect(isMonthDay(value)).toBe(false);
  });
  it('incluye los extremos y cruza el fin de año', () => {
    expect(inRecurringRange('12-15', '12-15', '01-10')).toBe(true);
    expect(inRecurringRange('12-31', '12-15', '01-10')).toBe(true);
    expect(inRecurringRange('01-01', '12-15', '01-10')).toBe(true);
    expect(inRecurringRange('01-10', '12-15', '01-10')).toBe(true);
    expect(inRecurringRange('01-11', '12-15', '01-10')).toBe(false);
    expect(inRecurringRange('12-14', '12-15', '01-10')).toBe(false);
    expect(inRecurringRange('06-15', '06-01', '06-30')).toBe(true);
    expect(inRecurringRange('07-01', '06-01', '06-30')).toBe(false);
  });
  it('calcula la aparición concreta de cada año', () => {
    expect(recurringOccurrence('12-15', '01-10', 2025)).toEqual({
      start: '2025-12-15',
      end: '2026-01-10',
    });
    expect(recurringOccurrence('02-29', '03-05', 2024)).toEqual({
      start: '2024-02-29',
      end: '2024-03-05',
    });
    expect(recurringOccurrence('02-29', '03-05', 2025)).toEqual({
      start: '2025-03-01',
      end: '2025-03-05',
    });
    expect(recurringOccurrence('02-20', '02-29', 2023)).toEqual({
      start: '2023-02-20',
      end: '2023-02-28',
    });
    expect(recurringOccurrence('12-20', '02-29', 2023)).toEqual({
      start: '2023-12-20',
      end: '2024-02-29',
    });
    expect(recurringOccurrence('02-29', '02-29', 2028)).toEqual({
      start: '2028-02-29',
      end: '2028-02-29',
    });
    expect(recurringOccurrence('02-29', '02-29', 2027)).toBeNull();
  });
  it('traduce el criterio anual a SQL con valores enlazados', () => {
    const sql = (search: PresentationSearch) => {
      const params: unknown[] = [];
      const text = presentationSearchSql(search, (value) => {
        params.push(value);
        return `$${params.length}`;
      });
      return { text, params };
    };
    const crossing = sql({ kind: 'recurring', from: '12-15', to: '01-10' });
    expect(crossing.text).toContain(' OR ');
    expect(crossing.params).toEqual(['12-15', '01-10']);
    expect(
      sql({ kind: 'recurring', from: '03-01', to: '03-31' }).text,
    ).toContain('BETWEEN');
    expect(sql({ kind: 'month', month: 3 }).params).toEqual(['03']);
    expect(sql({ kind: 'day', day: '02-29' }).params).toEqual(['02-29']);
    expect(sql({ kind: 'manual', q: '' }).text).toBe('true');
    const tags = sql({
      kind: 'tags',
      tags: [{ id: '33333333-3333-4333-a333-333333333333', name: 'Playa' }],
    });
    expect(tags.params).toEqual([['33333333-3333-4333-a333-333333333333']]);
    expect(tags.text).not.toContain('Playa');
  });
  it('rechaza rangos invertidos y días inexistentes', () => {
    for (const search of [
      { kind: 'range', from: '2024-05-02', to: '2024-05-01' },
      { kind: 'recurring', from: '02-30', to: '03-01' },
      { kind: 'month', month: 13 },
      { kind: 'tags', tags: [] },
    ])
      expect(
        presentationMatchQuerySchema.safeParse({ search, order: 'recent' })
          .success,
      ).toBe(false);
  });
});

describe('Búsqueda de fotos para presentaciones', () => {
  const owner = '44444444-4444-4444-a444-444444444444';
  const photo = '55555555-5555-4555-a555-555555555555';
  const serve = (rows: unknown[]) => {
    const query = vi.fn(async (_sql: string, _params: unknown[]) => rows);
    const app = express();
    app.use(express.json());
    app.use((_req, res, next) => {
      res.locals.user = { id: owner };
      next();
    });
    const router = express.Router();
    mountPresentations(
      router,
      { query } as unknown as DataSource,
      {} as StorageSettings,
    );
    app.use(router);
    app.use(errorHandler(pino({ level: 'silent' })));
    return { app, query };
  };
  it('devuelve una página de coincidencias con el total del criterio', async () => {
    const { app, query } = serve([
      { id: photo, taken: '2020-12-20', name: 'Cena', total: 7 },
    ]);
    const response = await request(app)
      .post('/presentations/matches')
      .send({
        search: { kind: 'recurring', from: '12-15', to: '01-10' },
        order: 'oldest',
        offset: 48,
      })
      .expect(200);
    expect(response.body).toEqual({
      items: [{ id: photo, taken: '2020-12-20', name: 'Cena' }],
      total: 7,
    });
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(sql).toContain('item.sort_at ASC');
    expect(params).toEqual([owner, false, '12-15', '01-10', 48, 48]);
  });
  it('resuelve todas las coincidencias en el servidor', async () => {
    const { app } = serve([{ id: photo, taken: null, name: '', total: 1500 }]);
    const response = await request(app)
      .post('/presentations/matches/all')
      .send({ search: { kind: 'favorites' }, order: 'random', seed: 'a1' })
      .expect(200);
    expect(response.body).toEqual({
      ids: [photo],
      total: 1500,
      truncated: true,
    });
  });
  it('valida el criterio antes de consultar', async () => {
    const { app, query } = serve([]);
    await request(app)
      .post('/presentations/matches')
      .send({ search: { kind: 'day', day: '02-31' }, order: 'recent' })
      .expect(400);
    await request(app)
      .post('/presentations/sort')
      .send({ ids: ['no-es-uuid'], order: 'recent' })
      .expect(400);
    expect(query).not.toHaveBeenCalled();
  });
  it('indica el campo rechazado al guardar sin tocar la base de datos', async () => {
    const { app, query } = serve([]);
    const response = await request(app)
      .post('/presentations')
      .send({
        config: { ...meeting, seconds: 0 },
        confirm: true,
        remove: false,
      })
      .expect(400);
    expect(response.body.error.issues).toEqual([
      { path: ['config', 'seconds'], message: 'El mínimo permitido es 2.' },
    ]);
    await request(app)
      .post('/presentations')
      .send({
        config: { ...meeting, state: 'Activa' },
        confirm: true,
        remove: false,
      })
      .expect(400);
    expect(query).not.toHaveBeenCalled();
  });
});

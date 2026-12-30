import { presentationSchema } from '@photos/shared';
import { describe, expect, it } from 'vitest';
import { isShowing } from '../src/modules/media/presentations.js';
import { assessPhoto } from '../src/modules/processing/photo-hash.js';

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

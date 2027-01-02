import { describe, expect, it } from 'vitest';
import { reminderSyncError, reminderSyncLabel } from './reminderSync';

describe('estado de la sincronización de recordatorios', () => {
  const now = Date.parse('2027-01-10T12:00:00.000Z');

  it('describe cuándo fue la última sincronización', () => {
    expect(reminderSyncLabel(null, now)).toBe('Última sincronización: nunca');
    expect(reminderSyncLabel('no-date', now)).toBe(
      'Última sincronización: nunca',
    );
    expect(reminderSyncLabel('2027-01-10T11:59:30.000Z', now)).toBe(
      'Última sincronización: hace un momento',
    );
    expect(reminderSyncLabel('2027-01-10T11:35:00.000Z', now)).toBe(
      'Última sincronización: hace 25 min',
    );
    expect(reminderSyncLabel('2027-01-09T08:00:00.000Z', now)).toMatch(
      /^Última sincronización: 9 ene/,
    );
  });

  it('explica los fallos sin códigos técnicos', () => {
    expect(reminderSyncError(null)).toBe('');
    expect(reminderSyncError('not_found')).toContain('al abrir Inicio');
    expect(reminderSyncError('dns')).toContain('automáticamente');
    expect(reminderSyncError('auth')).toContain('iniciar sesión');
  });
});

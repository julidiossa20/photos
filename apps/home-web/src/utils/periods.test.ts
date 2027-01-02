import { describe, expect, it } from 'vitest';
import {
  nextPeriodStart,
  periodDays,
  periodRange,
  periodTitle,
  rangeLabel,
  shiftPeriod,
} from './periods';

describe('periodos de Menús', () => {
  it('la semana va de lunes a domingo aunque cruce el año', () => {
    expect(periodRange('week', '2026-01-01')).toEqual({
      start: '2025-12-29',
      end: '2026-01-04',
    });
    expect(periodRange('week', '2026-03-08')).toEqual({
      start: '2026-03-02',
      end: '2026-03-08',
    });
  });

  it('divide el mes en quincenas según su duración', () => {
    expect(periodRange('fortnight', '2026-04-15')).toEqual({
      start: '2026-04-01',
      end: '2026-04-15',
    });
    expect(periodRange('fortnight', '2026-04-16')).toEqual({
      start: '2026-04-16',
      end: '2026-04-30',
    });
    expect(periodRange('fortnight', '2028-02-20').end).toBe('2028-02-29');
    expect(periodRange('fortnight', '2027-02-20').end).toBe('2027-02-28');
    expect(periodDays(periodRange('fortnight', '2026-01-31'))).toHaveLength(16);
  });

  it('calcula el mes completo, incluidos los bisiestos', () => {
    expect(periodRange('month', '2028-02-10')).toEqual({
      start: '2028-02-01',
      end: '2028-02-29',
    });
    expect(periodRange('month', '2100-02-10').end).toBe('2100-02-28');
  });

  it('avanza y retrocede entre quincenas, meses y años', () => {
    expect(shiftPeriod('fortnight', '2026-12-20', 1)).toBe('2027-01-01');
    expect(shiftPeriod('fortnight', '2027-01-03', -1)).toBe('2026-12-16');
    expect(shiftPeriod('fortnight', '2026-03-05', 1)).toBe('2026-03-16');
    expect(shiftPeriod('fortnight', '2026-03-20', -1)).toBe('2026-03-01');
    expect(shiftPeriod('month', '2026-01-31', 1)).toBe('2026-02-28');
    expect(shiftPeriod('month', '2028-03-31', -1)).toBe('2028-02-29');
    expect(shiftPeriod('month', '2026-12-10', 1)).toBe('2027-01-10');
    expect(shiftPeriod('week', '2026-12-30', 1)).toBe('2027-01-06');
    expect(shiftPeriod('day', '2028-02-28', 1)).toBe('2028-02-29');
  });

  it('propone como destino el inicio del periodo siguiente', () => {
    expect(nextPeriodStart('week', '2026-03-04')).toBe('2026-03-09');
    expect(nextPeriodStart('month', '2026-12-31')).toBe('2027-01-01');
    expect(nextPeriodStart('fortnight', '2026-02-10')).toBe('2026-02-16');
  });

  it('describe el periodo visible', () => {
    expect(periodTitle('fortnight', '2026-03-20')).toBe(
      'Segunda quincena de marzo de 2026',
    );
    expect(rangeLabel({ start: '2026-03-01', end: '2026-03-31' })).toBe(
      'Marzo de 2026',
    );
    expect(rangeLabel({ start: '2026-12-28', end: '2027-01-03' })).toMatch(
      /^Del 28 dic\.? de 2026 al 3 ene\.? de 2027$/,
    );
  });
});

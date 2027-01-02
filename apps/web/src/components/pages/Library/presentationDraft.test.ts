import { ApiError } from '@photos/api-client';
import {
  type Presentation,
  presentationConfig,
  presentationSchema,
} from '@photos/shared';
import { describe, expect, it } from 'vitest';
import {
  buildSearch,
  presentationIssues,
  saveFailure,
  searchDraft,
  suggestedAnnual,
} from './presentationDraft';

const photos = Array.from(
  { length: 44 },
  (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
);
const search = buildSearch({
  ...searchDraft(undefined, '2026-05-10'),
  kind: 'recurring',
  recurringFrom: '02-10',
  recurringTo: '02-14',
});
const birthday: Presentation = {
  id: '11111111-1111-4111-a111-111111111111',
  normal: false,
  name: 'Cumpleaños',
  description: '',
  enabled: true,
  schedule: 'once',
  start: '2027-02-10T00:00',
  end: '2027-02-14T23:59',
  zone: 'America/Bogota',
  priority: 1,
  autoplay: true,
  seconds: 60,
  transition: 'fade',
  count: 12,
  order: 'recent',
  criterion: 'all',
  year: 2026,
  from: '2026-05-10',
  to: '2026-05-10',
  collection: null,
  approved: photos,
  ...(search ? { search } : {}),
};

describe('Guardar una presentación', () => {
  it('acepta el caso Cumpleaños y rechaza el estado calculado que añade el listado', () => {
    expect(presentationSchema.safeParse(birthday).success).toBe(true);
    const listed = { ...birthday, state: 'Desactivada' };
    const rejected = presentationSchema.safeParse(listed);
    expect(rejected.success).toBe(false);
    expect(
      presentationIssues(rejected.error?.issues ?? [], 'once')[0]?.message,
    ).toMatch(/datos que no se guardan \(state\)/);
    expect(
      presentationSchema.safeParse(presentationConfig(listed)).success,
    ).toBe(true);
  });

  it('asocia cada error a su campo y a su paso', () => {
    const parsed = presentationSchema.safeParse({
      ...birthday,
      end: birthday.start,
      seconds: 0,
      approved: [photos[0], photos[0]],
    });
    const issues = presentationIssues(parsed.error?.issues ?? [], 'once');
    expect(issues.map(({ field, step }) => [field, step])).toEqual([
      ['selection', 1],
      ['seconds', 2],
      ['end', 2],
    ]);
    expect(issues.find((issue) => issue.field === 'end')?.message).toBe(
      'El fin de la reproducción debe ser posterior al inicio.',
    );
    const annual = presentationIssues(
      [{ path: ['config', 'end'], message: 'x' }],
      'annual',
    );
    expect(annual[0]?.field).toBe('annual');
  });

  it('distingue validación, permiso, conexión, selección y error interno', () => {
    const kind = (failure: unknown) => saveFailure(failure, 'once').kind;
    expect(
      kind(
        new ApiError(400, 'VALIDATION_ERROR', 'x', 'r', [
          { path: ['config', 'seconds'], message: 'y' },
        ]),
      ),
    ).toBe('validation');
    expect(kind(new ApiError(403, 'FORBIDDEN', 'x'))).toBe('permission');
    expect(kind(new ApiError(503, 'NETWORK_ERROR', 'x'))).toBe('connection');
    expect(kind(new ApiError(409, 'INVALID_SELECTION', 'x'))).toBe('selection');
    expect(kind(new ApiError(500, 'INTERNAL', 'x', 'abc'))).toBe('internal');
    expect(
      saveFailure(new ApiError(500, 'INTERNAL', 'x', 'abc'), 'once').message,
    ).toMatch(/referencia abc/);
  });

  it('sugiere reproducir cada año cuando la búsqueda es anual', () => {
    expect(suggestedAnnual(search)).toEqual({
      fromDay: '02-10',
      toDay: '02-14',
      fromTime: '00:00',
      toTime: '23:59',
    });
    expect(suggestedAnnual({ kind: 'month', month: 2 })?.toDay).toBe('02-29');
    expect(
      suggestedAnnual({ kind: 'range', from: '2026-01-01', to: '2026-01-02' }),
    ).toBeNull();
  });
});

// @vitest-environment jsdom

import type { Presentation } from '@photos/shared';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import { PresentationWizard } from './PresentationWizard';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const listed = {
  id: '11111111-1111-4111-a111-111111111111',
  normal: false,
  name: 'Cumpleaños',
  description: '',
  enabled: false,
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
  approved: ['22222222-2222-4222-a222-222222222222'],
  search: { kind: 'recurring', from: '02-10', to: '02-14' },
  state: 'Desactivada',
} as Presentation;

function open(initial: Presentation = listed) {
  const onSaved = vi.fn();
  render(
    <PresentationWizard
      initial={initial}
      saved
      onClose={vi.fn()}
      onSaved={onSaved}
    />,
  );
  return onSaved;
}

it('guarda una presentación listada sin enviar su estado y una sola vez', async () => {
  let finish: () => void = () => undefined;
  const save = vi.spyOn(api, 'savePresentation').mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const onSaved = open();
  fireEvent.click(screen.getByRole('switch', { name: /Activar presentación/ }));
  fireEvent.click(
    screen.getByRole('checkbox', { name: /visibles para todos/ }),
  );
  const button = screen.getByRole('button', { name: 'Guardar y activar' });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(save).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[0]?.[0]).not.toHaveProperty('state');
  expect(save.mock.calls[0]?.[0]).toMatchObject({ enabled: true, seconds: 60 });
  await act(async () => finish());
  expect(onSaved).toHaveBeenCalledWith(listed.id);
});

it('muestra el error bajo el campo, lo resume y enfoca el primero', () => {
  const save = vi.spyOn(api, 'savePresentation');
  open({ ...listed, name: '', seconds: 0 });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar desactivada' }));
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByText('Corrige 2 campos antes de guardar.')).toBeTruthy();
  expect(
    screen.getByText('Escribe un nombre de 1 a 100 caracteres.'),
  ).toBeTruthy();
  const name = screen.getByLabelText('Nombre');
  expect(name.getAttribute('aria-invalid')).toBe('true');
  expect(document.activeElement).toBe(name);
});

it('sugiere la programación anual sin activarla', () => {
  open();
  expect(
    screen.getByRole('radio', { name: /Entre dos fechas/ }),
  ).toHaveProperty('checked', true);
  fireEvent.click(
    screen.getByRole('button', { name: 'Reproducir cada año en esas fechas' }),
  );
  expect(screen.getByRole('radio', { name: /Cada año/ })).toHaveProperty(
    'checked',
    true,
  );
});

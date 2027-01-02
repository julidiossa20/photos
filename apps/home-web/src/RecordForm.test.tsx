// @vitest-environment jsdom

import { ApiError } from '@photos/api-client';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { today, withLists } from './client';
import { RecordForm } from './RecordForm';

afterEach(cleanup);

it('allows receiving a bill before its real amount is known', async () => {
  const snapshot = withLists({
    data: {},
    summary: [],
    byCategory: [],
    available: [],
    balances: [],
    goalTotals: [],
    currency: 'EUR',
    nextOffsets: {},
  });
  const commit = vi.fn(async () => {});
  render(
    <RecordForm
      group="bills"
      data={snapshot.data}
      period={`${today().slice(0, 7)}-01`}
      currency="EUR"
      applications={[]}
      commit={commit}
      onCancel={() => {}}
    />,
  );

  fireEvent.change(screen.getByLabelText('Nombre'), {
    target: { value: 'Electricidad' },
  });
  fireEvent.click(screen.getByLabelText('Ya recibí la factura'));

  expect(
    (screen.getByLabelText('Importe real facturado') as HTMLInputElement)
      .required,
  ).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

  await waitFor(() =>
    expect(commit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Electricidad',
        amount: null,
        received: today(),
      }),
    ),
  );
});

it('lists every rejected field and takes the person to each one', async () => {
  const snapshot = withLists({
    data: {},
    summary: [],
    byCategory: [],
    available: [],
    balances: [],
    goalTotals: [],
    currency: 'EUR',
    nextOffsets: {},
  });
  const commit = vi.fn(async () => {
    throw new ApiError(400, 'invalid', 'Revisa los datos.', undefined, [
      { path: ['name'], message: 'Escribe un nombre más corto.' },
      { path: ['provider'], message: 'Revisa el proveedor.' },
    ]);
  });
  render(
    <RecordForm
      group="bills"
      data={snapshot.data}
      period={`${today().slice(0, 7)}-01`}
      currency="EUR"
      applications={[]}
      commit={commit}
      onCancel={() => {}}
    />,
  );

  fireEvent.change(screen.getByLabelText('Nombre'), {
    target: { value: 'Electricidad' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

  const summary = await screen.findByRole('alert');
  expect(summary.textContent).toContain('Corrige 2 campos antes de guardar.');
  expect(screen.getByText('Revisa el proveedor.')).toBeTruthy();
  expect(
    (screen.getByLabelText('Nombre', { selector: 'input' }) as HTMLInputElement)
      .value,
  ).toBe('Electricidad');
  fireEvent.click(screen.getByRole('button', { name: 'Proveedor' }));
  expect(document.activeElement?.getAttribute('name')).toBe('provider');
});

it('names a meal after its recipe and only asks for a label with «Otro»', async () => {
  const snapshot = withLists({
    data: {
      recipes: [
        { id: 'recipe-1', name: 'Lentejas', servings: 3, ingredients: [] },
      ],
    },
    summary: [],
    byCategory: [],
    available: [],
    balances: [],
    goalTotals: [],
    currency: 'EUR',
    nextOffsets: {},
  });
  const commit = vi.fn(async () => {});
  render(
    <RecordForm
      group="meals"
      item={{ day: '2028-02-29' }}
      data={snapshot.data}
      period="2028-02-01"
      currency="EUR"
      applications={[]}
      commit={commit}
      onCancel={() => {}}
    />,
  );

  expect((screen.getByLabelText('Fecha') as HTMLInputElement).value).toBe(
    '2028-02-29',
  );
  expect(screen.getByLabelText(/¿Qué vamos a comer\?/)).toBeTruthy();
  expect(screen.queryByLabelText(/¿Qué momento\?/)).toBeNull();

  fireEvent.change(screen.getByLabelText(/Momento/, { selector: 'select' }), {
    target: { value: 'other' },
  });
  fireEvent.change(screen.getByLabelText(/¿Qué momento\?/), {
    target: { value: 'Picnic' },
  });
  fireEvent.change(screen.getByLabelText(/Receta/, { selector: 'select' }), {
    target: { value: 'recipe-1' },
  });
  expect(screen.queryByLabelText(/¿Qué vamos a comer\?/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

  await waitFor(() =>
    expect(commit).toHaveBeenCalledWith(
      expect.objectContaining({
        day: '2028-02-29',
        slot: 'other',
        slot_label: 'Picnic',
        recipe_id: 'recipe-1',
        title: '',
        servings: 3,
      }),
    ),
  );
});

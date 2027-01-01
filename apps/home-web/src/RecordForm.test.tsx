// @vitest-environment jsdom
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

// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api, type Snapshot } from '../../client';
import { RecordDialogs } from './RecordDialogs';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('changes only the receipt of a paid bill', async () => {
  const documents = vi.spyOn(api, 'documents').mockResolvedValue({
    items: [],
    nextOffset: null,
  } as never);
  const home = vi.spyOn(api, 'home').mockResolvedValue(undefined as never);
  const changed = vi.fn();
  const setNotice = vi.fn();
  render(
    <RecordDialogs
      dialog={{
        kind: 'receipt',
        item: { id: 'bill-1', paid: '2026-01-20', document_id: 'doc-1' },
      }}
      cardName={() => 'Luz'}
      data={{} as Snapshot['data']}
      snapshot={{ currency: 'EUR' } as Snapshot}
      period="2026-01-01"
      applications={['home', 'documents']}
      action={vi.fn()}
      changed={changed}
      locked={false}
      error=""
      setDialog={vi.fn()}
      setLocked={vi.fn()}
      setError={vi.fn()}
      setNotice={setNotice}
    />,
  );

  await waitFor(() => expect(documents).toHaveBeenCalled());
  await act(() => Promise.resolve());
  fireEvent.change(screen.getByLabelText('Recibo'), {
    target: { value: 'clear' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Guardar recibo', hidden: true }),
  );

  await waitFor(() => expect(changed).toHaveBeenCalled());
  expect(home).toHaveBeenCalledWith(
    '/bills/bill-1/document',
    expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ document_id: null }),
    }),
  );
  expect(setNotice).toHaveBeenCalledWith(
    'Recibo desvinculado. El pago no cambia.',
  );
});

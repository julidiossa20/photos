// @vitest-environment jsdom
import type { DocumentItem } from '@photos/shared';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../client';
import { LinkedDocument } from './LinkedDocument';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const receipt = {
  id: 'recibo',
  name: 'Transferencia marzo',
  annexKind: 'payment_receipt',
} as DocumentItem;

it('muestra los anexos autorizados y destaca el justificante', async () => {
  const documents = vi
    .spyOn(api, 'documents')
    .mockImplementation(async <T,>() => [receipt] as T);
  render(<LinkedDocument id="factura" eager />);
  expect(await screen.findByText('Transferencia marzo')).toHaveProperty(
    'href',
    expect.stringContaining('/documents/view/recibo'),
  );
  expect(screen.getByText('Justificante de pago')).toBeTruthy();
  expect(screen.getByText(/registra el pago en la factura/)).toBeTruthy();
  expect(documents).toHaveBeenCalledWith(
    '/factura/annexes',
    {},
    expect.any(AbortSignal),
  );
});

it('consulta los anexos solo bajo demanda y tolera la falta de acceso', async () => {
  const documents = vi
    .spyOn(api, 'documents')
    .mockRejectedValue(new Error('Sin acceso'));
  render(<LinkedDocument id="factura" />);
  expect(screen.getByRole('link', { name: 'Abrir documento' })).toBeTruthy();
  expect(documents).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Ver anexos' }));
  await waitFor(() =>
    expect(
      screen.getByText('Este documento no tiene anexos que puedas consultar.'),
    ).toBeTruthy(),
  );
});

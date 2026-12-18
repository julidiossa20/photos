// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import StoragePage from './StoragePage';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('abre Papelera y muestra el resultado SHA-256 del archivo elegido', async () => {
  const empty = { count: 0, bytes: 0 };
  vi.spyOn(api, 'storageOverview').mockResolvedValue({
    photographs: { count: 1, bytes: 2048 },
    videos: empty,
    derivatives: empty,
    trash: empty,
    unlinked: empty,
    largest: [{ id: 'photo', name: 'Paisaje', bytes: 2048, trashed: false }],
  });
  const check = vi
    .spyOn(api, 'verifyOriginal')
    .mockResolvedValue({ status: 'hash-mismatch' });
  render(
    <MemoryRouter>
      <StoragePage />
    </MemoryRouter>,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Verificar SHA-256 de Paisaje' }),
  );
  expect((await screen.findByRole('alert')).textContent).toContain(
    'El SHA-256 del original difiere',
  );
  expect(check).toHaveBeenCalledWith('photo', expect.any(AbortSignal));
  expect(
    screen.getByRole('link', { name: 'Abrir Papelera' }).getAttribute('href'),
  ).toBe('/library?view=trash');
});

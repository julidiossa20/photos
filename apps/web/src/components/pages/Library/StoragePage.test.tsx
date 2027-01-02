// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import StoragePage from './StoragePage';

const maintenance = {
  ready: 4,
  pending: 0,
  running: 0,
  failed: 1,
  withoutPlayback: 1,
  failures: [
    { id: 'broken', name: 'Cumpleaños.mov', error: 'unsupported' as const },
  ],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('reintenta un archivo fallido y revisa las vistas previas por lotes', async () => {
  vi.spyOn(api, 'storageOverview').mockReturnValue(new Promise(() => {}));
  vi.spyOn(api, 'mediaMaintenance').mockResolvedValue(maintenance);
  const retry = vi.spyOn(api, 'retryFailedMedia').mockResolvedValue({
    count: 1,
  });
  const scan = vi
    .spyOn(api, 'scanDerivatives')
    .mockResolvedValue({ checked: 4, requeued: 2, next: null });
  render(
    <MemoryRouter>
      <StoragePage />
    </MemoryRouter>,
  );
  expect(await screen.findByText('Formato o códec no compatible')).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Reintentar Cumpleaños.mov' }),
  );
  expect(
    await screen.findByText('Un archivo vuelve a la cola de procesamiento.'),
  ).toBeTruthy();
  expect(retry).toHaveBeenCalledWith(['broken'], expect.any(AbortSignal));
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Buscar vistas previas que faltan',
    }),
  );
  expect(
    await screen.findByText(
      'Revisión terminada. Se regenerarán 2 vistas previas que faltaban.',
    ),
  ).toBeTruthy();
  expect(scan).toHaveBeenCalledWith(undefined, expect.any(AbortSignal));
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
  vi.spyOn(api, 'mediaMaintenance').mockResolvedValue({
    ...maintenance,
    failed: 0,
    failures: [],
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

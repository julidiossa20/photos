// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { TakeoutImport } from './TakeoutImport';

vi.mock('../../../services/api', () => ({
  api: {
    takeoutInbox: vi.fn(),
    takeoutEntries: vi.fn(),
  },
  errorMessage: (error: unknown) =>
    error instanceof Error ? error.message : 'No se pudo cargar.',
}));

import { api } from '../../../services/api';

afterEach(cleanup);

it('permite elegir el informe de un trabajo anterior sin convertirlo en una importación nueva', async () => {
  const recent = '11111111-1111-4111-8111-111111111111';
  const earlier = '22222222-2222-4222-8222-222222222222';
  vi.mocked(api.takeoutInbox).mockResolvedValue({
    available: false,
    storageReady: true,
    sources: [],
    active: null,
    jobs: [
      {
        id: recent,
        status: 'finished',
        kind: 'folder',
        completed: 1,
        failed: 1,
        total: 2,
      },
      {
        id: earlier,
        status: 'failed',
        kind: 'archive',
        completed: 1,
        failed: 1,
        total: 3,
      },
    ],
  });
  vi.mocked(api.takeoutEntries).mockResolvedValue({
    items: [
      {
        part: 0,
        path: 'Takeout/Google Photos/foto.jpg',
        status: 'finished',
        errorCode: null,
      },
      {
        part: 0,
        path: 'Takeout/Google Photos/video.mp4',
        status: 'failed',
        errorCode: 'MEDIA_FORMAT_UNSUPPORTED',
      },
    ],
    nextOffset: null,
  });

  render(
    <MemoryRouter>
      <TakeoutImport onImported={() => undefined} />
    </MemoryRouter>,
  );

  const history = await screen.findByRole('combobox', {
    name: 'Historial de importaciones',
  });
  expect(
    screen.queryByRole('heading', { name: 'Resultado de la importación' }),
  ).toBeNull();
  expect(
    screen
      .getByText('Seleccionar', { selector: 'li' })
      .getAttribute('aria-current'),
  ).toBe('step');
  fireEvent.change(history, { target: { value: earlier } });
  expect(
    await screen.findByRole('heading', {
      name: 'Resultado de la importación',
    }),
  ).toBeTruthy();
  expect(await screen.findByText('Conservado')).toBeTruthy();
  expect(await screen.findByText('Con errores')).toBeTruthy();
  expect(api.takeoutEntries).toHaveBeenLastCalledWith(
    earlier,
    0,
    expect.any(AbortSignal),
  );
  expect(
    screen.getByRole('button', { name: 'Descargar informe JSON' }),
  ).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'Organizar esta importación' })
      .getAttribute('href'),
  ).toBe(`/library?import=${earlier}`);
});

// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from './api';
import { Library } from './Library';

beforeEach(() => {
  // jsdom does not implement scrolling; the library restores positions with it.
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

it('presenta la carpeta heredada y reserva la revisión para el modo administrador', async () => {
  const query = vi.spyOn(api, 'documents').mockImplementation(
    async (path) =>
      (path === '/folders'
        ? [
            {
              id: 'principal',
              parentId: null,
              name: 'Familia',
              description: null,
              canOrganize: false,
            },
            {
              id: 'subcarpeta',
              parentId: 'principal',
              name: 'Certificados',
              description: null,
              canOrganize: false,
            },
          ]
        : path.startsWith('/periods')
          ? { months: [], undated: 0 }
          : { items: [], nextOffset: null, nextCursor: null }) as never,
  );
  render(
    <MemoryRouter initialEntries={['/?folder=principal']}>
      <Library admin={false} />
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { name: 'Familia' });
  for (const region of [
    screen.getByRole('main'),
    screen.getByRole('navigation', { name: 'Biblioteca documental' }),
  ]) {
    expect(
      within(region).getByRole('link', { name: 'Certificados' }),
    ).not.toBeNull();
  }
  expect(screen.getByRole('link', { name: 'Mis aportaciones' })).not.toBeNull();
  expect(
    screen.queryByRole('link', { name: 'Aportaciones pendientes' }),
  ).toBeNull();
  expect(screen.queryByRole('button', { name: /^Carpeta$/ })).toBeNull();
  expect(query).toHaveBeenCalledWith(
    '?folder=principal&order=date&criterion=document',
    {},
    expect.any(AbortSignal),
  );
});

it('recorre la cronología por años y meses antes de pedir documentos', async () => {
  localStorage.setItem(
    'photos-documents-library',
    JSON.stringify({ level: 'years' }),
  );
  const query = vi.spyOn(api, 'documents').mockImplementation(
    async (path) =>
      (path === '/folders'
        ? []
        : path.startsWith('/periods')
          ? {
              months: [
                { period: '2027-01', count: 3 },
                { period: '2026-12', count: 2 },
              ],
              undated: 1,
            }
          : { items: [], nextOffset: null, nextCursor: null }) as never,
  );
  render(
    <MemoryRouter initialEntries={['/?view=library']}>
      <Library admin={false} />
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /^2027/ }));
  expect(query.mock.calls.some(([path]) => String(path).startsWith('?'))).toBe(
    false,
  );
  fireEvent.click(await screen.findByRole('button', { name: /^Enero/ }));
  await screen.findByText(/Mostrando desde Enero de 2027/);
  expect(query).toHaveBeenCalledWith(
    '?view=library&from=2027-01&order=date&criterion=document',
    {},
    expect.any(AbortSignal),
  );
});

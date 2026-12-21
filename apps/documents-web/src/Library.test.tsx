// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from './api';
import { Library } from './Library';

afterEach(() => {
  cleanup();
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
        : { items: [], nextOffset: null }) as never,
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
    '?folder=principal',
    {},
    expect.any(AbortSignal),
  );
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../../client';
import { HomeNavigation } from './HomeNavigation';

beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  vi.restoreAllMocks();
});

function renderNavigation() {
  render(
    <MemoryRouter>
      <HomeNavigation
        applications={['home']}
        current="start"
        sectionUrl={(view) => `/?view=${view}`}
        togglePrivacy={() => {}}
      />
    </MemoryRouter>,
  );
  const menu = screen.getByTitle('Opciones de cuenta').closest('details');
  if (menu) menu.open = true;
}

it('signs out from the account menu with the shared session client', async () => {
  const logout = vi
    .spyOn(api, 'logout')
    .mockReturnValue(new Promise<void>(() => {}));
  renderNavigation();

  fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));

  expect(logout).toHaveBeenCalledTimes(1);
  expect(
    (
      screen.getByRole('button', {
        name: 'Cerrando sesión…',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
});

it('keeps the session and explains the failure when signing out fails', async () => {
  vi.spyOn(api, 'logout').mockRejectedValue(new Error('Sin conexión.'));
  renderNavigation();

  fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));

  expect((await screen.findByRole('alert')).textContent).toContain(
    'Sin conexión.',
  );
  expect(
    (screen.getByRole('button', { name: 'Cerrar sesión' }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
});

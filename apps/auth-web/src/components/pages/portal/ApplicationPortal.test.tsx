// @vitest-environment jsdom
import type { FamilyStatus, UserProfile } from '@photos/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationPortal } from './ApplicationPortal';

const user: UserProfile = {
  id: 'ada',
  name: 'Ada',
  email: 'ada@example.test',
  role: 'USER',
  createdAt: '2025-01-01T00:00:00Z',
};

function show(family: FamilyStatus, toggleAdmin = vi.fn()) {
  render(
    <MemoryRouter>
      <ApplicationPortal
        user={user}
        family={family}
        toggleAdmin={toggleAdmin}
        chooseAccount={vi.fn()}
      />
    </MemoryRouter>,
  );
  return toggleAdmin;
}

afterEach(cleanup);

describe('Portal de aplicaciones', () => {
  it('ofrece activar el modo Administrador cuando el perfil no tiene aplicaciones', () => {
    const toggleAdmin = show({
      role: 'administrator',
      admin: false,
      epoch: '1',
      canSwitch: true,
      applications: [],
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Activar modo Administrador' }),
    );
    expect(toggleAdmin).toHaveBeenCalledOnce();
  });

  it('mantiene el aviso general para quien no puede administrar', () => {
    show({ role: 'reader', admin: false, epoch: '1', applications: [] });
    expect(
      screen.getByText('Tu cuenta todavía no tiene aplicaciones asignadas.'),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Activar modo Administrador' }),
    ).toBeNull();
  });
});

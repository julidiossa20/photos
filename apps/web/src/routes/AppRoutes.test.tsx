// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from './AppRoutes';
import { SessionContext } from '../store/session-context';
import type { Session } from '../store/session-context';

afterEach(cleanup);
function show(path: string, session: Session) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SessionContext.Provider
        value={{ session, reload: vi.fn(), clear: vi.fn() }}
      >
        <AppRoutes />
      </SessionContext.Provider>
    </MemoryRouter>,
  );
}

describe('Rutas iniciales', () => {
  it('envía a inicio de sesión desde una ruta privada sin sesión', async () => {
    show('/profile', { state: 'anonymous' });
    expect(
      await screen.findByRole('heading', { name: 'Inicia sesión' }),
    ).toBeTruthy();
    expect(screen.getByLabelText('Correo electrónico')).toBeTruthy();
    const password = screen.getByLabelText('Contraseña');
    expect(password.getAttribute('autocomplete')).toBe('current-password');
    expect(password.hasAttribute('aria-describedby')).toBe(false);
  });

  it('exhibe el estado de carga de una ruta privada', () => {
    show('/dashboard', { state: 'loading' });
    expect(screen.getByRole('status').textContent).toContain('Comprobando');
  });

  it('muestra el formulario de registro al navegar desde inicio de sesión', async () => {
    show('/login', { state: 'anonymous' });
    fireEvent.click(screen.getByRole('link', { name: 'Crea una cuenta' }));

    expect(
      await screen.findByRole('heading', { name: 'Crea tu cuenta' }),
    ).toBeTruthy();
    const name = screen.getByLabelText('Nombre');
    const email = screen.getByLabelText('Correo electrónico');
    const password = screen.getByLabelText('Contraseña');
    const hint = screen.getByText('Usa al menos 12 caracteres.');
    expect(password.getAttribute('aria-describedby')).toBe(hint.id);
    expect(password.getAttribute('autocomplete')).toBe('new-password');
    expect(password.getAttribute('minlength')).toBe('12');

    fireEvent.change(name, { target: { value: 'Ada' } });
    fireEvent.change(email, { target: { value: 'ada@example.test' } });
    fireEvent.change(password, { target: { value: 'passphrase-test' } });
    const form = name.closest('form');
    if (!form) throw new Error('Falta el formulario de registro');
    expect(Object.fromEntries(new FormData(form))).toEqual({
      name: 'Ada',
      email: 'ada@example.test',
      password: 'passphrase-test',
    });
    expect(screen.getByRole('button', { name: 'Crear cuenta' })).toBeTruthy();
  });

  it('presenta el perfil de la cuenta autenticada', () => {
    show('/profile', {
      state: 'authenticated',
      user: {
        id: 'test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    expect(screen.getByRole('heading', { name: 'Perfil' })).toBeTruthy();
    expect(screen.getByText('ada@example.test')).toBeTruthy();
  });
});

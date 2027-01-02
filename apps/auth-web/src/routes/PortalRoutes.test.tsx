// @vitest-environment jsdom
import { ApiError } from '@photos/api-client';
import type { FamilyStatus, UserProfile } from '@photos/shared';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../client';
import { browser } from '../navigation';
import { PortalRoutes } from './PortalRoutes';

const user: UserProfile = {
  id: 'ada',
  name: 'Ada',
  email: 'ada@example.test',
  role: 'USER',
  createdAt: '2025-01-01T00:00:00Z',
};
const family: FamilyStatus = {
  role: 'reader',
  admin: false,
  epoch: '1',
  applications: ['photos', 'documents'],
};

function show(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <PortalRoutes />
    </MemoryRouter>,
  );
}

let replace: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  replace = vi.spyOn(browser, 'replace').mockImplementation(() => undefined);
  vi.spyOn(api, 'setFamilyContext').mockImplementation(() => undefined);
  vi.spyOn(api, 'getAndroidRelease').mockReturnValue(new Promise(() => {}));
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
  cleanup();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Entrada central', () => {
  it('muestra el inicio de sesión sin sesión y sin contenido protegido', async () => {
    let reject!: (cause: unknown) => void;
    vi.spyOn(api, 'me').mockReturnValue(
      new Promise((_, fail) => {
        reject = fail;
      }),
    );
    show('/?return=%2Fdocuments%2Fview%2F7');
    expect(screen.getByRole('status').textContent).toContain('Comprobando');
    expect(screen.queryByLabelText('Correo electrónico')).toBeNull();
    reject(new ApiError(401, 'UNAUTHORIZED', 'Inicia sesión.'));
    expect(
      await screen.findByRole('heading', { name: 'Iniciar sesión' }),
    ).toBeTruthy();
    expect(screen.getByText('Documents')).toBeTruthy();
    expect(screen.queryByText('Aplicaciones')).toBeNull();
    const email = screen.getByLabelText('Correo electrónico');
    expect(email.getAttribute('type')).toBe('email');
    expect(email.getAttribute('autocomplete')).toBe('username');
    expect(email.getAttribute('autocapitalize')).toBe('none');
    expect(email.getAttribute('spellcheck')).toBe('false');
    const password = screen.getByLabelText('Contraseña');
    expect(password.getAttribute('autocomplete')).toBe('current-password');
    const toggle = screen.getByRole('button', { name: 'Mostrar contraseña' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(password.getAttribute('type')).toBe('text');
    expect(replace).not.toHaveBeenCalled();
  });

  it('vuelve al destino seguro tras iniciar sesión', async () => {
    vi.spyOn(api, 'me').mockRejectedValue(
      new ApiError(401, 'UNAUTHORIZED', 'Inicia sesión.'),
    );
    const login = vi.spyOn(api, 'login').mockResolvedValue(undefined);
    show('/?return=%2Fdocuments%2Fview%2F7');
    fireEvent.change(await screen.findByLabelText('Correo electrónico'), {
      target: { value: 'ada@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Contraseña'), {
      target: { value: 'secreto' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar sesión' }));
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(
        '/auth/?return=%2Fdocuments%2Fview%2F7',
      ),
    );
    expect(login).toHaveBeenCalledWith({
      email: 'ada@example.test',
      password: 'secreto',
    });
  });

  it('abre directamente el destino permitido con una sesión válida', async () => {
    vi.spyOn(api, 'me').mockResolvedValue(user);
    vi.spyOn(api, 'familyStatus').mockResolvedValue(family);
    show('/?return=%2Fdocuments%2Fview%2F7');
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('/documents/view/7'),
    );
    expect(screen.getByRole('status').textContent).toContain('Abriendo');
    expect(screen.queryByText('Aplicaciones')).toBeNull();
  });

  it.each([
    '%2F%2Fevil.example',
    'javascript%3Aalert(1)',
    'https%3A%2F%2Fevil.example%2Flibrary',
    '%2Fhome%2F',
  ])('no sigue un destino inseguro o sin permiso: %s', async (target) => {
    vi.spyOn(api, 'me').mockResolvedValue(user);
    vi.spyOn(api, 'familyStatus').mockResolvedValue(family);
    show(`/?return=${target}`);
    expect(
      await screen.findAllByRole('link', { name: 'Aplicaciones' }),
    ).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it('muestra el portal si el destino devuelve de inmediato a la entrada', async () => {
    vi.spyOn(api, 'me').mockResolvedValue(user);
    vi.spyOn(api, 'familyStatus').mockResolvedValue(family);
    sessionStorage.setItem('photos-auth-return', `${Date.now()}|/library`);
    show('/?return=%2Flibrary');
    expect(
      await screen.findAllByRole('link', { name: 'Aplicaciones' }),
    ).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });
});

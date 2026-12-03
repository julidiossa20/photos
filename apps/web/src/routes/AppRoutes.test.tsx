// @vitest-environment jsdom
import { ApiError } from '@photos/api-client';
import type { MediaItem } from '@photos/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../services/api';
import type { Session } from '../store/session-context';
import { SessionContext } from '../store/session-context';
import { AppRoutes } from './AppRoutes';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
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
  it('intenta iniciar sesión al registrar y explica un acceso rechazado', async () => {
    const register = vi.spyOn(api, 'register').mockResolvedValue();
    const login = vi
      .spyOn(api, 'login')
      .mockRejectedValue(
        new ApiError(401, 'UNAUTHORIZED', 'Credenciales inválidas.'),
      );
    show('/register', { state: 'anonymous' });
    const name = await screen.findByLabelText('Nombre');
    fireEvent.change(name, { target: { value: 'Ada' } });
    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: 'ada@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Contraseña'), {
      target: { value: 'passphrase-test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'contraseña anterior',
    );
    expect(register).toHaveBeenCalledOnce();
    expect(login).toHaveBeenCalledWith({
      email: 'ada@example.test',
      password: 'passphrase-test',
    });
  });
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

  it('sube un archivo desde la biblioteca y actualiza el indicador de progreso', async () => {
    vi.spyOn(api, 'listMedia').mockResolvedValue({
      items: [],
      nextCursor: null,
    });
    const upload = vi
      .spyOn(api, 'uploadFile')
      .mockResolvedValue({ id: 'media', snapshotPending: false });
    show('/library', {
      state: 'authenticated',
      user: {
        id: 'test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    expect(screen.getByRole('heading', { name: 'Biblioteca' })).toBeTruthy();
    const file = new File(['bytes'], 'synthetic.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Fotos y vídeos JPEG, PNG o MP4'), {
      target: { files: [file] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Subir archivos' }));
    expect(await screen.findByText('1 de 1 archivos guardados')).toBeTruthy();
    expect(upload).toHaveBeenCalledWith(
      file,
      expect.any(String),
      expect.any(AbortSignal),
    );
  });
  it('pagina la biblioteca y abre el visor con navegación entre elementos', async () => {
    const first: MediaItem = {
      id: 'media-a',
      kind: 'photo',
      mime: 'image/png',
      title: 'Foto sintética',
      originalName: 'a.png',
      size: 1024,
      capturedAt: '2025-01-15T12:00:00Z',
      localTime: null,
      archived: null,
      description: null,
      width: 64,
      height: 48,
      durationSeconds: null,
      processingStatus: 'ready',
      camera: null,
      captureSource: null,
      hasLocation: false,
      favorite: false,
      trashedAt: null,
      modifiedAt: null,
      conflicts: [],
    };
    const second: MediaItem = {
      ...first,
      id: 'media-b',
      title: 'Otra foto',
      capturedAt: null,
    };
    const cursor = { id: first.id, sortAt: '2025-01-15T12:00:00Z' };
    const listMedia = vi
      .spyOn(api, 'listMedia')
      .mockResolvedValueOnce({ items: [first], nextCursor: cursor })
      .mockResolvedValueOnce({ items: [second], nextCursor: null });
    vi.spyOn(api, 'getMedia').mockImplementation(async (id) =>
      id === first.id ? first : second,
    );
    show('/library', {
      state: 'authenticated',
      user: {
        id: 'test',
        name: 'Ada',
        email: 'ada@example.test',
        role: 'USER',
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Cargar más' }));
    expect(
      await screen.findByRole('heading', { name: 'Fecha desconocida' }),
    ).toBeTruthy();
    expect(listMedia).toHaveBeenLastCalledWith(
      cursor,
      expect.any(AbortSignal),
      'library',
      undefined,
      {},
    );
    fireEvent.click(screen.getByRole('link', { name: 'Foto sintética' }));
    expect(
      await screen.findByRole('heading', { name: 'Foto sintética' }),
    ).toBeTruthy();
    expect(screen.getByText('64 × 48')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(
      await screen.findByRole('heading', { name: 'Otra foto' }),
    ).toBeTruthy();
  });
});

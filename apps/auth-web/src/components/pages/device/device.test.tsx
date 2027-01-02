// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { releaseForm } from './AndroidReleaseAdmin';
import { ServerSetup } from './ServerSetup';

const native = vi.hoisted(() => ({
  probeServerOrigin: vi.fn(),
  saveServerOrigin: vi.fn(),
}));
vi.mock('@photos/native', async (original) => ({
  ...(await original<typeof import('@photos/native')>()),
  ...native,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function type(value: string) {
  fireEvent.change(screen.getByLabelText(/Dirección del servidor/), {
    target: { value },
  });
}

describe('Conexión con el servidor', () => {
  it('marca el campo y no contacta con un origen inválido', async () => {
    render(<ServerSetup reload={vi.fn()} />);
    type('http://fotos.example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Conectar' }));
    expect(await screen.findByText(/debe empezar por https/)).toBeTruthy();
    expect(
      screen
        .getByLabelText(/Dirección del servidor/)
        .getAttribute('aria-invalid'),
    ).toBe('true');
    expect(native.probeServerOrigin).not.toHaveBeenCalled();
  });

  it('muestra el error de la comprobación y no guarda el servidor', async () => {
    native.probeServerOrigin.mockResolvedValue({
      ok: false,
      message: 'El certificado del servidor no es de confianza.',
    });
    render(<ServerSetup reload={vi.fn()} />);
    type('https://fotos.example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Conectar' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'certificado',
    );
    expect(native.saveServerOrigin).not.toHaveBeenCalled();
  });

  it('pide confirmación antes de cambiar un servidor existente', async () => {
    native.probeServerOrigin.mockResolvedValue({ ok: true });
    native.saveServerOrigin.mockResolvedValue(undefined);
    const leave = vi.fn(async () => {});
    const reload = vi.fn();
    render(
      <ServerSetup
        current="https://antiguo.example.com"
        leave={leave}
        reload={reload}
      />,
    );
    type('https://nuevo.example.com/');
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar servidor' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('subidas pendientes');
    expect(native.saveServerOrigin).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Cambiar y cerrar sesión' }),
    );
    await waitFor(() =>
      expect(native.saveServerOrigin).toHaveBeenCalledWith(
        'https://nuevo.example.com',
      ),
    );
    expect(leave).toHaveBeenCalledOnce();
    expect(reload).toHaveBeenCalledWith('/auth/');
  });
});

describe('Publicación del APK', () => {
  it('valida cada campo por separado', () => {
    const form = new FormData();
    form.set('versionName', '1.2.0');
    form.set('versionCode', '5');
    form.set('minSupportedVersionCode', '6');
    form.set('minAndroidSdk', '24');
    form.set('releaseNotes', 'Copia de seguridad\n\nMenos batería ');
    const result = releaseForm(form);
    expect(Object.keys(result.errors).sort()).toEqual([
      'apk',
      'minSupportedVersionCode',
    ]);
    expect(result.fields?.releaseNotes).toEqual([
      'Copia de seguridad',
      'Menos batería',
    ]);
  });

  it('acepta un APK con campos válidos', () => {
    const form = new FormData();
    form.set('apk', new File(['apk'], 'photos.apk'));
    form.set('versionName', '1.2.0');
    form.set('versionCode', '5');
    form.set('minSupportedVersionCode', '4');
    form.set('minAndroidSdk', '24');
    const result = releaseForm(form);
    expect(result.errors).toEqual({});
    expect(result.fields).toMatchObject({ versionCode: 5, minAndroidSdk: 24 });
  });
});

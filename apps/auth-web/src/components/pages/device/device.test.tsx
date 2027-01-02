// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerSetup } from './ServerSetup';

const native = vi.hoisted(() => ({
  probeServerOrigin: vi.fn(),
  saveServerOrigin: vi.fn(),
  serverIsFixed: vi.fn(() => false),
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
  it('muestra sin formulario el servidor fijado por la compilación', () => {
    native.serverIsFixed.mockReturnValueOnce(true);
    render(<ServerSetup current="https://fotos.example.com" />);
    expect(screen.getByText(/configurada para este servidor/)).toBeTruthy();
    expect(screen.queryByLabelText(/Dirección del servidor/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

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

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HelpTutorial } from './HelpTutorial';

afterEach(cleanup);

it('avanza, retrocede, muestra el resultado y repite sin hacer peticiones', () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  try {
    render(
      <HelpTutorial
        steps={['Abre Álbumes', 'Elige un nombre']}
        result="Tu álbum aparece en la carpeta."
      />,
    );
    const back = screen.getByRole('button', {
      name: 'Atrás',
    }) as HTMLButtonElement;
    expect(back.disabled).toBe(true);
    expect(screen.getByText('Abre Álbumes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('Paso 2 de 2')).toBeTruthy();
    expect(screen.queryByText('Abre Álbumes')).toBeNull();
    fireEvent.click(back);
    expect(screen.getByText('Paso 1 de 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver resultado' }));
    expect(screen.getByText('Tu álbum aparece en la carpeta.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Repetir ejemplo' }));
    expect(screen.getByText('Paso 1 de 2')).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    fetchSpy.mockRestore();
  }
});

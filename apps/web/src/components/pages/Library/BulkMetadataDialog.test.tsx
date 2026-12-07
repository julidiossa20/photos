// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import { BulkMetadataDialog } from './BulkMetadataDialog';
import { formatPartialCapture } from './captureDate';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Edición masiva desde la galería', () => {
  it('muestra solo la precisión conocida', () => {
    expect(formatPartialCapture({ precision: 'year', value: '1998' })).toBe(
      '1998',
    );
    expect(formatPartialCapture({ precision: 'month', value: '2005-08' })).toBe(
      'agosto de 2005',
    );
    expect(
      formatPartialCapture({ precision: 'day', value: '2005-08-15' }),
    ).toBe('15 de agosto de 2005');
  });

  it('permite revisar y cancelar sin enviar escrituras', async () => {
    const review = vi.spyOn(api, 'reviewMetadata').mockResolvedValue({
      operationId: 'review-one',
      targets: [{ id: 'first', revision: 0 }],
      unavailable: ['removed'],
    });
    const apply = vi.spyOn(api, 'applyMetadataBatch');
    const close = vi.fn();
    render(
      <BulkMetadataDialog
        ids={['first', 'removed']}
        onClose={close}
        onApplied={vi.fn()}
      />,
    );
    expect(screen.getByText('2 archivos seleccionados')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Título'), {
      target: { value: 'set' },
    });
    fireEvent.change(screen.getByLabelText('Nuevo título'), {
      target: { value: 'Verano' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar cambios' }));
    const heading = await screen.findByRole('heading', {
      name: 'Revisa los cambios',
    });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByText('Título. Verano')).toBeTruthy();
    expect(screen.getByText(/1 archivo ya no está disponible/)).toBeTruthy();
    expect(review).toHaveBeenCalledWith(['first', 'removed']);
    expect(apply).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(close).toHaveBeenCalledOnce();
    expect(apply).not.toHaveBeenCalled();
  });

  it('aplica solo los campos revisados y vuelve a revisar los conflictos', async () => {
    const review = vi
      .spyOn(api, 'reviewMetadata')
      .mockResolvedValueOnce({
        operationId: 'review-one',
        targets: [
          { id: 'first', revision: 1 },
          { id: 'second', revision: 2 },
        ],
        unavailable: [],
      })
      .mockResolvedValueOnce({
        operationId: 'review-two',
        targets: [{ id: 'second', revision: 3 }],
        unavailable: [],
      });
    const apply = vi.spyOn(api, 'applyMetadataBatch').mockResolvedValue({
      items: [
        { id: 'first', status: 'applied' },
        { id: 'second', status: 'conflict' },
      ],
    });
    const refresh = vi.fn();
    render(
      <BulkMetadataDialog
        ids={['first', 'second']}
        onClose={vi.fn()}
        onApplied={refresh}
      />,
    );
    fireEvent.change(screen.getByLabelText('Descripción'), {
      target: { value: 'clear' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar cambios' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Confirmar cambios en 2' }),
    );
    expect(await screen.findByText('Actualizados (1)')).toBeTruthy();
    expect(
      screen.getByText('Cambiaron después de la revisión (1)'),
    ).toBeTruthy();
    expect(refresh).toHaveBeenCalledOnce();
    expect(apply).toHaveBeenCalledWith({
      operationId: 'review-one',
      targets: [
        { id: 'first', revision: 1 },
        { id: 'second', revision: 2 },
      ],
      changes: { description: null },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Revisar fallidos (1)' }),
    );
    expect(
      await screen.findByRole('button', { name: 'Confirmar cambios en 1' }),
    ).toBeTruthy();
    expect(review).toHaveBeenLastCalledWith(['second']);
    expect(apply).toHaveBeenCalledOnce();
  });
});

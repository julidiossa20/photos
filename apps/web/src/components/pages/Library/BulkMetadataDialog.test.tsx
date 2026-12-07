// @vitest-environment jsdom
import { ApiError } from '@photos/api-client';
import { metadataBatchLimit } from '@photos/shared';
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
          { id: 'removed', revision: 2 },
        ],
        unavailable: [],
      })
      .mockResolvedValueOnce({
        operationId: 'review-two',
        targets: [{ id: 'second', revision: 3 }],
        unavailable: ['removed'],
      });
    const apply = vi
      .spyOn(api, 'applyMetadataBatch')
      .mockResolvedValueOnce({
        items: [
          { id: 'first', status: 'applied' },
          { id: 'second', status: 'conflict' },
          { id: 'removed', status: 'conflict' },
        ],
      })
      .mockResolvedValueOnce({ items: [{ id: 'second', status: 'applied' }] });
    const refresh = vi.fn();
    render(
      <BulkMetadataDialog
        ids={['first', 'second', 'removed']}
        onClose={vi.fn()}
        onApplied={refresh}
      />,
    );
    fireEvent.change(screen.getByLabelText('Descripción'), {
      target: { value: 'clear' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar cambios' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Confirmar cambios en 3' }),
    );
    expect(await screen.findByText('Actualizados (1)')).toBeTruthy();
    expect(
      screen.getByText('Cambiaron después de la revisión (2)'),
    ).toBeTruthy();
    expect(refresh).toHaveBeenCalledOnce();
    expect(apply).toHaveBeenCalledWith({
      operationId: 'review-one',
      targets: [
        { id: 'first', revision: 1 },
        { id: 'second', revision: 2 },
        { id: 'removed', revision: 2 },
      ],
      changes: { description: null },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Revisar fallidos (2)' }),
    );
    const confirm = await screen.findByRole('button', {
      name: 'Confirmar cambios en 1',
    });
    expect(screen.getByText('Actualizados (1)')).toBeTruthy();
    expect(review).toHaveBeenLastCalledWith(['second', 'removed']);
    expect(apply).toHaveBeenCalledOnce();
    fireEvent.click(confirm);
    expect(await screen.findByText('Actualizados (2)')).toBeTruthy();
    expect(screen.queryByText(/Cambiaron después de la revisión/)).toBeNull();
    expect(screen.getByText('Ya no están disponibles (1)')).toBeTruthy();
    expect(apply).toHaveBeenLastCalledWith({
      operationId: 'review-two',
      targets: [{ id: 'second', revision: 3 }],
      changes: { description: null },
    });
  });

  it('conserva los lotes confirmados al revisar pendientes vencidos y reintenta solo los pendientes con la misma operación', async () => {
    const first = Array.from(
      { length: metadataBatchLimit },
      (_, index) => `item-${index}`,
    );
    const pending = 'pending';
    const review = vi
      .spyOn(api, 'reviewMetadata')
      .mockResolvedValueOnce({
        operationId: 'first',
        targets: first.map((id) => ({ id, revision: 1 })),
        unavailable: [],
      })
      .mockResolvedValueOnce({
        operationId: 'expired',
        targets: [{ id: pending, revision: 1 }],
        unavailable: [],
      })
      .mockResolvedValueOnce({
        operationId: 'renewed',
        targets: [{ id: pending, revision: 2 }],
        unavailable: [],
      });
    const apply = vi
      .spyOn(api, 'applyMetadataBatch')
      .mockResolvedValueOnce({
        items: first.map((id) => ({ id, status: 'applied' })),
      })
      .mockRejectedValueOnce(
        new ApiError(409, 'METADATA_BATCH_EXPIRED', 'Revisión vencida.'),
      )
      .mockRejectedValueOnce(new Error('Respuesta perdida'))
      .mockResolvedValueOnce({ items: [{ id: pending, status: 'applied' }] });
    render(
      <BulkMetadataDialog
        ids={[...first, pending]}
        onClose={vi.fn()}
        onApplied={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText('Descripción'), {
      target: { value: 'clear' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Revisar cambios' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Confirmar cambios en 101' }),
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Volver a revisar pendientes',
      }),
    );
    const confirm = await screen.findByRole('button', {
      name: 'Confirmar cambios en 1',
    });
    expect(review).toHaveBeenLastCalledWith([pending]);
    expect(screen.getByText('Actualizados (100)')).toBeTruthy();
    fireEvent.click(confirm);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Reintentar pendientes' }),
    );
    expect(await screen.findByText('Actualizados (101)')).toBeTruthy();
    expect(apply.mock.calls.map(([batch]) => batch.operationId)).toEqual([
      'first',
      'expired',
      'renewed',
      'renewed',
    ]);
  });
});

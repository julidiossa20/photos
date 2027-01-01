// @vitest-environment jsdom

import type { MediaItem } from '@photos/shared';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import { SingleMetadataEditor } from './SingleMetadataEditor';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const base = {
  id: 'photo',
  originalName: 'IMG_0001.jpg',
  title: 'Cumpleaños',
  description: 'En casa',
  capturedAt: '2020-05-01T08:00:00.000Z',
  localTime: '2020-05-01T10:00:00',
  captureOffsetMinutes: 120,
  hasLocation: false,
} as MediaItem;

async function open(item: MediaItem) {
  vi.spyOn(api, 'listTags').mockResolvedValue({ items: [], nextOffset: null });
  const save = vi.fn();
  await act(async () => {
    render(
      <MemoryRouter>
        <SingleMetadataEditor
          item={item}
          busy={false}
          onCancel={vi.fn()}
          onSubmit={save}
        />
      </MemoryRouter>,
    );
  });
  return save;
}

it('precarga los valores sin selectores de modo y no envía nada si no cambian', async () => {
  const save = await open(base);
  expect(screen.getByLabelText<HTMLInputElement>('Título').value).toBe(
    'Cumpleaños',
  );
  expect(screen.getByLabelText<HTMLInputElement>('Hora').value).toBe('10:00');
  expect(screen.queryByRole('option', { name: 'Sin cambios' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByText('No hay cambios que guardar.')).toBeTruthy();
});

it('envía solo los campos modificados, vacía con null y conserva la zona horaria', async () => {
  const save = await open(base);
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText('Hora'), {
    target: { value: '11:15' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  expect(save).toHaveBeenCalledWith({
    changes: { title: null, capturedAt: '2020-05-01T11:15:00+02:00' },
    usedTags: [],
  });
});

it('precarga favorita y la envía solo cuando cambia', async () => {
  const save = await open({ ...base, favorite: true });
  const favorite = screen.getByRole<HTMLInputElement>('switch', {
    name: 'Favorita',
  });
  expect(favorite.checked).toBe(true);
  fireEvent.click(favorite);
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  expect(save).toHaveBeenCalledWith({
    changes: { favorite: false },
    usedTags: [],
  });
});

it('conserva la precisión de una fecha parcial', async () => {
  const save = await open({
    ...base,
    capturedAt: null,
    localTime: null,
    captureOffsetMinutes: null,
    partialCapture: { precision: 'month', value: '2005-08' },
  });
  expect(screen.getByLabelText<HTMLSelectElement>('Precisión').value).toBe(
    'month',
  );
  fireEvent.change(screen.getByLabelText('Descripción'), {
    target: { value: 'Vacaciones' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  expect(save).toHaveBeenCalledWith({
    changes: { description: 'Vacaciones' },
    usedTags: [],
  });
});

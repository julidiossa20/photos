// @vitest-environment jsdom
import { type MediaItem, parseMediaArea } from '@photos/shared';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import { MetadataEditor } from './MetadataEditor';
import PlacesPage from './PlacesPage';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('abre un grupo en la galería y centra el mapa con una búsqueda local', async () => {
  const search = vi.spyOn(api, 'listPhotoPlaces').mockResolvedValue([
    {
      area: '-75,0,-72,6',
      longitude: -74,
      latitude: 4,
      count: 2,
      sampleId: 'photo',
      coverId: null,
    },
  ]);
  render(
    <MemoryRouter>
      <PlacesPage />
    </MemoryRouter>,
  );
  expect(
    screen
      .getByRole('img', { name: 'Mapa de fotografías' })
      .querySelector('path'),
  ).toBeTruthy();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Zona 1, 2 fotos' }),
  );
  const target = screen
    .getByRole('link', { name: 'Ver fotos de esta zona' })
    .getAttribute('href');
  expect(
    new URL(target ?? '', 'http://localhost').searchParams.get('area'),
  ).toBe('-75,0,-72,6');
  fireEvent.change(
    screen.getByRole('searchbox', { name: 'Buscar ciudad o país' }),
    {
      target: { value: 'bogota' },
    },
  );
  fireEvent.click(screen.getByRole('button', { name: /Bogotá.*Colombia/ }));
  await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
  const area = parseMediaArea(search.mock.calls[1]?.[0] ?? '');
  expect(area?.[0]).toBeLessThan(-74);
  expect(area?.[2]).toBeGreaterThan(-74);
  fireEvent.click(screen.getByRole('button', { name: 'Acercar mapa' }));
  await waitFor(() => expect(search).toHaveBeenCalledTimes(3));
});

it('rellena las coordenadas actuales y entrega las corregidas al editor existente', async () => {
  const read = vi
    .spyOn(api, 'getMediaLocation')
    .mockResolvedValue({ latitude: 0, longitude: 2, altitude: null });
  const save = vi.fn();
  const item = { id: 'photo', hasLocation: true } as MediaItem;
  render(
    <MetadataEditor
      item={item}
      busy={false}
      onCancel={vi.fn()}
      onSubmit={save}
    />,
  );
  fireEvent.change(screen.getByLabelText('Ubicación'), {
    target: { value: 'set' },
  });
  const latitude = await screen.findByRole<HTMLInputElement>('spinbutton', {
    name: 'Latitud',
  });
  expect(latitude.value).toBe('0');
  expect(read).toHaveBeenCalledWith(item.id, expect.any(AbortSignal));
  fireEvent.change(latitude, { target: { value: '4.62' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      changes: { location: { latitude: 4.62, longitude: 2, altitude: null } },
    }),
  );
});

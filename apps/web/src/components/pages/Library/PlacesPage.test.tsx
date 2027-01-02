// @vitest-environment jsdom

import type { MediaBounds, PhotoPlace } from '@photos/shared';
import { type MediaItem, parseMediaArea } from '@photos/shared';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useEffect } from 'react';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import type { MapCamera, MapCommand } from './MapCanvas';
import { MapSettingsDialog } from './MapSettingsDialog';
import PlacesPage from './PlacesPage';
import { SingleMetadataEditor } from './SingleMetadataEditor';
import { ViewerLocation } from './ViewerLocation';

vi.mock('./MapCanvas', () => ({
  default: function MapStub({
    initial,
    command,
    groups,
    onView,
    onPick,
  }: {
    initial: MapCamera;
    command?: MapCommand;
    groups?: PhotoPlace[];
    onView(bounds: MediaBounds, camera: MapCamera): void;
    onPick(value: PhotoPlace): void;
  }) {
    const next = command && 'camera' in command ? command.camera : initial;
    useEffect(() => {
      if (next !== initial) {
        const { latitude, longitude } = next;
        onView(
          [longitude - 2, latitude - 2, longitude + 2, latitude + 2],
          next,
        );
      }
    }, [initial, next, onView]);
    return (
      <section aria-label="Mapa de recuerdos">
        <button
          type="button"
          onClick={() =>
            onView([-10, -5, 10, 5], { latitude: 0, longitude: 0, zoom: 4 })
          }
        >
          Actualizar encuadre
        </button>
        {groups?.map((group) => (
          <button type="button" key={group.area} onClick={() => onPick(group)}>
            Seleccionar grupo
          </button>
        ))}
      </section>
    );
  },
}));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

it('retira el GPS anterior al navegar entre fotos con igual revisión', async () => {
  const first = { id: 'primera', revision: 1, hasLocation: true } as MediaItem;
  const second = { ...first, id: 'segunda' };
  const result = (latitude: number, longitude: number) => ({
    location: { latitude, longitude, altitude: null, source: 'exif' },
    original: null,
    candidates: [],
    label: null,
    status: 'unknown' as const,
    revision: 1,
  });
  let finish: ((value: ReturnType<typeof result>) => void) | undefined;
  const waiting = new Promise<ReturnType<typeof result>>((resolve) => {
    finish = resolve;
  });
  const read = vi
    .spyOn(api, 'mapLocation')
    .mockResolvedValueOnce(result(40.416775, -3.70379))
    .mockReturnValueOnce(waiting);
  vi.spyOn(api, 'mapSettings').mockResolvedValue({
    tiles: 'local',
    theme: 'system',
    allowTiles: false,
    geocoder: 'none',
    allowGeocoding: false,
    automatic: false,
    recognizeLocal: true,
    photonConfigured: false,
    backfill: false,
  });
  const tree = (item: MediaItem) => (
    <MemoryRouter>
      <ViewerLocation item={item} manage={false} onChange={vi.fn()} />
    </MemoryRouter>
  );
  const { rerender } = render(tree(first));
  await screen.findByText('40.416775, -3.70379');
  rerender(tree(second));
  expect(screen.queryByText('40.416775, -3.70379')).toBeNull();
  expect(screen.getByText('Buscando ubicación…')).toBeTruthy();
  expect(read.mock.calls[0]?.[1]?.aborted).toBe(true);
  finish?.(result(6.244212, -75.581211));
  await screen.findByText('6.244212, -75.581211');
});

it('activa el mapa externo sin autorizar el servicio de direcciones', async () => {
  const save = vi.spyOn(api, 'saveMapSettings').mockResolvedValue(undefined);
  const onSaved = vi.fn();
  render(
    <MapSettingsDialog
      settings={{
        tiles: 'local',
        theme: 'system',
        allowTiles: false,
        geocoder: 'none',
        allowGeocoding: false,
        automatic: false,
        recognizeLocal: true,
        photonConfigured: false,
        backfill: false,
      }}
      onSaved={onSaved}
      onClose={vi.fn()}
    />,
  );
  expect(
    screen.getByRole('checkbox', { name: /Identificar dónde/ }),
  ).toHaveProperty('checked', true);
  fireEvent.click(
    screen.getByRole('checkbox', { name: /Autorizar y activar/ }),
  );
  fireEvent.change(screen.getByRole('combobox', { name: 'Apariencia' }), {
    target: { value: 'dark' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Guardar configuración' }),
  );
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledWith({
    tiles: 'openfreemap',
    theme: 'dark',
    allowTiles: true,
    geocoder: 'none',
    allowGeocoding: false,
    automatic: false,
    recognizeLocal: true,
  });
});

it('abre un grupo en la galería y centra el mapa con una búsqueda local', async () => {
  window.history.replaceState(null, '', '/library/places');
  vi.spyOn(api, 'mapSettings').mockResolvedValue({
    tiles: 'local',
    theme: 'system',
    allowTiles: false,
    geocoder: 'none',
    allowGeocoding: false,
    automatic: false,
    recognizeLocal: true,
    photonConfigured: false,
    backfill: false,
  });
  vi.spyOn(api, 'listOrganization').mockResolvedValue({
    items: [],
    breadcrumbs: [],
    nextOffset: null,
  });
  const gallery = vi
    .spyOn(api, 'listMedia')
    .mockResolvedValue({ items: [], nextCursor: null });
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
    <BrowserRouter>
      <PlacesPage />
    </BrowserRouter>,
  );
  fireEvent.click(
    await screen.findByRole(
      'button',
      { name: 'Seleccionar grupo' },
      { timeout: 5000 },
    ),
  );
  await waitFor(() =>
    expect(gallery).toHaveBeenLastCalledWith(
      undefined,
      expect.any(AbortSignal),
      'library',
      undefined,
      { area: '-75,0,-72,6' },
    ),
  );
  fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar un lugar' }), {
    target: { value: 'bogota' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar lugar' }));
  fireEvent.click(screen.getByRole('button', { name: /Bogotá.*Colombia/ }));
  await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
  const area = parseMediaArea(search.mock.calls[1]?.[0] ?? '');
  expect(area?.[0]).toBeLessThan(-74);
  expect(area?.[2]).toBeGreaterThan(-74);

  // The destination is already in history while the previous tree remains mounted.
  window.history.pushState(null, '', '/profile');
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar encuadre' }));
  expect(window.location.pathname).toBe('/profile');
  expect(window.location.search).toBe('');
});

it('rellena las coordenadas actuales y entrega las corregidas al editor individual', async () => {
  const read = vi
    .spyOn(api, 'getMediaLocation')
    .mockResolvedValue({ latitude: 0, longitude: 2, altitude: null });
  vi.spyOn(api, 'listTags').mockResolvedValue({ items: [], nextOffset: null });
  const save = vi.fn();
  const item = { id: 'photo', hasLocation: true } as MediaItem;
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
  const latitude = await screen.findByRole<HTMLInputElement>('spinbutton', {
    name: 'Latitud',
  });
  expect(latitude.value).toBe('0');
  expect(read).toHaveBeenCalledWith(item.id, expect.any(AbortSignal));
  fireEvent.change(latitude, { target: { value: '4.62' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  expect(save).toHaveBeenCalledWith({
    changes: { location: { latitude: 4.62, longitude: 2, altitude: null } },
    usedTags: [],
  });
});

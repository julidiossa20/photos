// @vitest-environment jsdom
import type { MediaItem } from '@photos/shared';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import { SimilarPhotos } from './SimilarPhotos';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const reference: MediaItem = {
  id: 'primera',
  title: 'Panorama',
  originalName: 'panorama.jpg',
  kind: 'photo',
  mime: 'image/jpeg',
  width: 4000,
  height: 3000,
  size: 2 * 1024,
  revision: 0,
  capturedAt: null,
  localTime: null,
  archived: null,
  description: null,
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
const version = {
  ...reference,
  id: 'segunda',
  title: 'Recorte',
  width: 2000,
  height: 1500,
};

it('compara dos fotos y guarda tipo y representante solo al confirmar', async () => {
  vi.spyOn(api, 'getSimilarPhotos').mockResolvedValue({
    available: true,
    group: null,
    items: [
      {
        id: version.id,
        title: version.title,
        originalName: version.originalName,
        possibleBurst: false,
        possibleVersion: true,
        grouped: false,
      },
    ],
  });
  vi.spyOn(api, 'getMedia').mockResolvedValue(version);
  const save = vi.spyOn(api, 'createPhotoGroup').mockResolvedValue(undefined);
  render(
    <MemoryRouter>
      <SimilarPhotos item={reference} />
    </MemoryRouter>,
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Buscar fotos similares' }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Comparar con Recorte' }),
  );
  const dialog = within(screen.getByRole('dialog', { name: 'Comparar fotos' }));
  expect(dialog.getByText('4000 × 3000 px')).toBeTruthy();
  expect(await dialog.findByText('2000 × 1500 px')).toBeTruthy();
  expect(dialog.getAllByText('2 KiB')).toHaveLength(2);
  fireEvent.click(dialog.getByRole('button', { name: 'Cerrar diálogo' }));
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'Incluir Recorte en el grupo' }),
  );
  fireEvent.change(screen.getByLabelText('Tipo de grupo'), {
    target: { value: 'versions' },
  });
  fireEvent.change(screen.getByLabelText('Foto representativa'), {
    target: { value: version.id },
  });
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar grupo' }));
  expect(await screen.findByText('Grupo guardado.')).toBeTruthy();
  expect(save).toHaveBeenCalledWith({
    kind: 'versions',
    representativeId: version.id,
    memberIds: [reference.id, version.id],
  });
});

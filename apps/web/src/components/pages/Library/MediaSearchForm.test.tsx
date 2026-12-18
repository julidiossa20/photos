// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import { MediaSearchForm } from './MediaSearchForm';
import { SmartAlbumDialog } from './SmartAlbumDialog';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('envía juntos el texto, la categoría, el origen y los límites numéricos', async () => {
  vi.spyOn(api, 'listTags').mockResolvedValue({ items: [], nextOffset: null });
  vi.spyOn(api, 'listSearchAlbums').mockResolvedValue([]);
  const search = vi.fn();
  await act(async () => {
    render(<MediaSearchForm initial={{ kind: 'video' }} onSearch={search} />);
  });
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'Viaje' },
  });
  fireEvent.change(screen.getByLabelText('Procedencia'), {
    target: { value: 'takeout' },
  });
  fireEvent.change(screen.getByLabelText('Ancho mínimo (px)'), {
    target: { value: '1920' },
  });
  fireEvent.change(screen.getByLabelText('Duración mínima (s)'), {
    target: { value: '0' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
  expect(search).toHaveBeenCalledWith({
    kind: 'video',
    q: 'Viaje',
    origin: 'takeout',
    minWidth: 1920,
    minDuration: 0,
  });
});

it('guarda las reglas aplicadas como un álbum inteligente', async () => {
  const rules = { q: 'viaje', minWidth: 800 };
  const album = {
    id: 'album',
    name: 'Viajes',
    description: null,
    coverId: null,
    count: 0,
    rules,
  };
  const create = vi.spyOn(api, 'createAlbum').mockResolvedValue(album);
  const onSaved = vi.fn();
  render(
    <SmartAlbumDialog rules={rules} onSaved={onSaved} onClose={vi.fn()} />,
  );
  fireEvent.change(screen.getByLabelText('Nombre del álbum'), {
    target: { value: 'Viajes' },
  });
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar álbum' }));
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(album));
  expect(create).toHaveBeenCalledWith({ name: 'Viajes', rules });
});

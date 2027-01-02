// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import { NativeVideo } from './NativeVideo';

const pause = vi.fn();
const load = vi.fn();
const play = vi.fn(() => Promise.resolve());

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(load);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  pause.mockClear();
  load.mockClear();
  play.mockClear();
});

function player() {
  const element = screen.getByLabelText<HTMLVideoElement>('Viaje');
  let time = 0;
  Object.defineProperty(element, 'currentTime', {
    get: () => time,
    set: (value: number) => {
      time = value;
    },
  });
  Object.defineProperty(element, 'paused', { get: () => false });
  return element;
}

it('renueva el enlace caducado, reanuda en la misma posición y libera el vídeo', async () => {
  const links = vi
    .spyOn(api, 'streamLink')
    .mockResolvedValueOnce({
      url: 'https://photos.test/first',
      expiresAt: Date.now() + 600_000,
    })
    .mockResolvedValueOnce({
      url: 'https://photos.test/second',
      expiresAt: Date.now() + 600_000,
    });
  const { unmount } = render(<NativeVideo id="media-1" title="Viaje" />);
  const element = player();
  await waitFor(() =>
    expect(element.getAttribute('src')).toBe('https://photos.test/first'),
  );
  expect(element.hidden).toBe(false);
  element.currentTime = 42;
  element.dispatchEvent(new Event('error'));
  await waitFor(() =>
    expect(element.getAttribute('src')).toBe('https://photos.test/second'),
  );
  element.currentTime = 0;
  element.dispatchEvent(new Event('loadedmetadata'));
  expect(element.currentTime).toBe(42);
  expect(play).toHaveBeenCalled();
  expect(links).toHaveBeenCalledTimes(2);

  unmount();
  expect(pause).toHaveBeenCalled();
  expect(load).toHaveBeenCalled();
  expect(element.hasAttribute('src')).toBe(false);
});

it('ofrece reintentar cuando no se obtiene el enlace', async () => {
  const links = vi
    .spyOn(api, 'streamLink')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({
      url: 'https://photos.test/again',
      expiresAt: Date.now() + 600_000,
    });
  render(<NativeVideo id="media-1" title="Viaje" />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Reintentar vídeo' }),
  );
  await waitFor(() =>
    expect(screen.getByLabelText('Viaje').getAttribute('src')).toBe(
      'https://photos.test/again',
    ),
  );
  expect(links).toHaveBeenCalledTimes(2);
});

it('usa el enlace firmado de la vista previa familiar', async () => {
  const library = vi.spyOn(api, 'streamLink');
  const link = vi.fn().mockResolvedValue({
    url: 'https://photos.test/family',
    expiresAt: Date.now() + 600_000,
  });
  render(<NativeVideo id="request-1" title="Aporte" link={link} />);
  await waitFor(() =>
    expect(screen.getByLabelText('Aporte').getAttribute('src')).toBe(
      'https://photos.test/family',
    ),
  );
  expect(link).toHaveBeenCalledWith(expect.any(AbortSignal));
  expect(library).not.toHaveBeenCalled();
});

// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import { SlideImage } from './SlideImage';

class LoadingImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_value: string) {
    queueMicrotask(() => this.onload?.());
  }
}

beforeEach(() => {
  vi.stubGlobal('Image', LoadingImage);
  let count = 0;
  URL.createObjectURL = vi.fn(() => `blob:slide-${++count}`);
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const photo = new Blob(['x'], { type: 'image/webp' });

it('muestra la miniatura cuando falta la vista previa y la informa como válida', async () => {
  const derivative = vi
    .spyOn(api, 'getDerivative')
    .mockImplementation((_id, kind) =>
      kind === 'preview'
        ? Promise.reject(Object.assign(new Error('404'), { status: 404 }))
        : Promise.resolve(photo),
    );
  const onResult = vi.fn();
  render(
    <SlideImage
      id="a"
      next={undefined}
      special={undefined}
      playing={false}
      onResult={onResult}
    />,
  );
  expect(
    (await screen.findByAltText('Recuerdo familiar')).getAttribute('src'),
  ).toBe('blob:slide-1');
  expect(onResult).toHaveBeenCalledWith('a', true);
  expect(derivative).toHaveBeenCalledWith(
    'a',
    'thumbnail',
    expect.any(AbortSignal),
    30_000,
  );
  expect(screen.queryByText(/No se pudo/)).toBeNull();
});

it('precarga la siguiente foto sin cancelar la actual y usa la ruta autorizada del recuerdo especial', async () => {
  const signals: AbortSignal[] = [];
  const memory = vi
    .spyOn(api, 'memoryImage')
    .mockImplementation((_show, _id, signal) => {
      signals.push(signal);
      return Promise.resolve(photo);
    });
  const derivative = vi.spyOn(api, 'getDerivative');
  const { rerender } = render(
    <SlideImage id="a" next="b" special="show" playing />,
  );
  await screen.findByAltText('Recuerdo familiar');
  await waitFor(() =>
    expect(memory).toHaveBeenCalledWith(
      'show',
      'b',
      expect.any(AbortSignal),
      'preview',
      30_000,
    ),
  );
  rerender(<SlideImage id="b" next="a" special="show" playing={false} />);
  await waitFor(() =>
    expect(
      screen.getByAltText('Recuerdo familiar').getAttribute('src'),
    ).toBe('blob:slide-2'),
  );
  expect(memory).toHaveBeenCalledTimes(2);
  expect(signals.every((signal) => !signal.aborted)).toBe(true);
  expect(derivative).not.toHaveBeenCalled();
});

// @vitest-environment jsdom
import type { Playback } from '@photos/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../../../services/api';
import { MemoryPlayer } from './Memories';

const slides = vi.hoisted(() => ({ mounts: 0, failing: new Set<string>() }));

vi.mock('./SlideImage', async () => {
  const { useEffect } = await import('react');
  return {
    SlideImage({
      id,
      onResult,
    }: {
      id: string;
      onResult?(id: string, ok: boolean): void;
    }) {
      useEffect(() => {
        slides.mounts += 1;
      }, []);
      useEffect(() => {
        onResult?.(id, !slides.failing.has(id));
      }, [id, onResult]);
      return <span data-testid="slide">{id}</span>;
    },
  };
});

beforeEach(() => {
  vi.useFakeTimers();
  slides.mounts = 0;
  slides.failing.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const advance = (milliseconds: number) =>
  act(() => vi.advanceTimersByTimeAsync(milliseconds));

it('mantiene el avance y la imagen cuando cada consulta solo cambia el vencimiento', async () => {
  const memories = vi.spyOn(api, 'memories').mockImplementation(() =>
    Promise.resolve<Playback>({
      ids: ['a', 'b', 'c'],
      special: 'navidad',
      seconds: 20,
      expires: 10_000,
    }),
  );
  render(<MemoryPlayer preview={undefined} account="test" />);
  await advance(0);
  expect(screen.getByTestId('slide').textContent).toBe('a');
  await advance(20_100);
  expect(memories.mock.calls.length).toBeGreaterThan(1);
  expect(screen.getByTestId('slide').textContent).toBe('b');
  expect(slides.mounts).toBe(1);
});

it('salta una foto irrecuperable sin detener la presentación', async () => {
  slides.failing.add('b');
  render(
    <MemoryPlayer
      preview={{ ids: ['a', 'b', 'c'], seconds: 20 }}
      account="test"
    />,
  );
  await advance(20_000);
  expect(screen.getByTestId('slide').textContent).toBe('b');
  await advance(1_300);
  expect(screen.getByTestId('slide').textContent).toBe('c');
});

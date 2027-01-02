import { type RefObject, useEffect, useRef } from 'react';

type Point = { x: number; y: number };

/** Horizontal swipe long enough and mostly sideways, or undefined. */
export function swipeDirection(
  start: Point,
  end: Point,
  minimum = 60,
): 'previous' | 'next' | undefined {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) < minimum || Math.abs(dy) > Math.abs(dx) / 2)
    return undefined;
  return dx > 0 ? 'previous' : 'next';
}

/** Pinch ratio between two-finger distances: above 1 opens, below 1 closes. */
export function pinchDirection(startDistance: number, endDistance: number) {
  if (startDistance <= 0) return undefined;
  const ratio = endDistance / startDistance;
  if (ratio > 1.25) return 'in' as const;
  if (ratio < 0.8) return 'out' as const;
  return undefined;
}

const distance = ([first, second]: Point[]) =>
  first && second ? Math.hypot(first.x - second.x, first.y - second.y) : 0;

/**
 * Touch gestures of a viewer: swipe to change item and pinch to zoom.
 * Mouse and pen keep the existing buttons and keyboard shortcuts.
 */
export function useTouchGestures(
  target: RefObject<HTMLElement | null>,
  {
    zoomed,
    onSwipe,
    onPinch,
  }: {
    zoomed: boolean;
    onSwipe(direction: 'previous' | 'next'): void;
    onPinch(direction: 'in' | 'out'): void;
  },
) {
  const handlers = useRef({ zoomed, onSwipe, onPinch });
  handlers.current = { zoomed, onSwipe, onPinch };

  useEffect(() => {
    const element = target.current;
    if (!element) return;
    const pointers = new Map<number, Point>();
    let start: Point | undefined;
    let pinchStart = 0;
    let pinched = false;

    const down = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      if (
        event.target instanceof Element &&
        event.target.closest('video, button, a, input')
      )
        return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 1) {
        start = { x: event.clientX, y: event.clientY };
        pinched = false;
      }
      if (pointers.size === 2) {
        pinchStart = distance([...pointers.values()]);
        start = undefined;
      }
    };
    const move = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size !== 2 || pinched) return;
      const direction = pinchDirection(
        pinchStart,
        distance([...pointers.values()]),
      );
      if (direction) {
        pinched = true;
        handlers.current.onPinch(direction);
      }
    };
    const up = (event: PointerEvent) => {
      if (!pointers.delete(event.pointerId)) return;
      if (
        event.type === 'pointerup' &&
        start &&
        !pinched &&
        !handlers.current.zoomed
      ) {
        const direction = swipeDirection(start, {
          x: event.clientX,
          y: event.clientY,
        });
        if (direction) handlers.current.onSwipe(direction);
      }
      if (!pointers.size) start = undefined;
    };
    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);
    return () => {
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', up);
    };
  }, [target]);
}

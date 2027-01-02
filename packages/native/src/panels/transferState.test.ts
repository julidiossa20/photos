import { describe, expect, it } from 'vitest';
import {
  actionError,
  type QueueItem,
  stableEta,
  suggestedTarget,
  summarizeQueue,
} from './transferState';
import { pinchDirection, swipeDirection } from './useTouchGestures';

const item = (
  status: QueueItem['status'],
  size = 100,
  bytesSent = 0,
  error?: string,
): QueueItem => ({
  id: status + size + bytesSent,
  name: 'a',
  size,
  bytesSent,
  status,
  error,
});

describe('summarizeQueue', () => {
  it('counts done, pending and failed and ignores cancelled files', () => {
    const summary = summarizeQueue([
      item('completed', 100, 100),
      item('duplicate', 50, 0),
      item('uploading', 100, 40),
      item('failed', 100, 10, 'network'),
      item('cancelled', 500),
    ]);
    expect(summary).toMatchObject({
      phase: 'uploading',
      done: 2,
      pending: 1,
      failed: 1,
      total: 4,
      bytes: 350,
      bytesSent: 200,
      percent: 57,
    });
  });

  it('separates the server processing from the transfer', () => {
    expect(summarizeQueue([item('uploading', 100, 100)]).phase).toBe(
      'processing',
    );
  });

  it('shows Wi-Fi waits only when the queue is limited to Wi-Fi', () => {
    const queue = [item('waiting_network')];
    expect(summarizeQueue(queue).label).toBe('Esperando conexión');
    expect(summarizeQueue(queue, { wifiOnly: true }).label).toBe(
      'Esperando Wi-Fi',
    );
  });

  it('reports paused before waiting and failures after pending work', () => {
    expect(
      summarizeQueue([item('paused'), item('waiting_charging')]).phase,
    ).toBe('paused');
    expect(
      summarizeQueue([item('failed'), item('completed', 1, 1)]).phase,
    ).toBe('failed');
    expect(summarizeQueue([]).phase).toBe('empty');
  });
});

describe('stableEta', () => {
  it('needs three steady samples', () => {
    expect(stableEta([100, 100], 1000)).toBeUndefined();
    expect(stableEta([100, 400, 50], 1000)).toBeUndefined();
    expect(stableEta([100, 110, 90], 1000)).toBe(10);
  });
});

describe('share helpers', () => {
  it('suggests Photos only when every file is an image or a video', () => {
    expect(
      suggestedTarget([{ mimeType: 'image/jpeg' }, { mimeType: 'video/mp4' }]),
    ).toBe('media');
    expect(
      suggestedTarget([
        { mimeType: 'image/jpeg' },
        { mimeType: 'application/pdf' },
      ]),
    ).toBe('document');
    expect(suggestedTarget([])).toBe('document');
  });

  it('keeps cancelled pickers silent', () => {
    expect(actionError('cancelled', 'Fallo')).toBe('');
    expect(actionError('network', 'Fallo')).toBe('Fallo');
  });
});

describe('touch gestures', () => {
  it('recognises horizontal swipes only', () => {
    expect(swipeDirection({ x: 200, y: 0 }, { x: 100, y: 10 })).toBe('next');
    expect(swipeDirection({ x: 100, y: 0 }, { x: 200, y: 10 })).toBe(
      'previous',
    );
    expect(swipeDirection({ x: 100, y: 0 }, { x: 180, y: 90 })).toBeUndefined();
    expect(swipeDirection({ x: 100, y: 0 }, { x: 130, y: 0 })).toBeUndefined();
  });

  it('recognises clear pinches', () => {
    expect(pinchDirection(100, 140)).toBe('in');
    expect(pinchDirection(100, 70)).toBe('out');
    expect(pinchDirection(100, 105)).toBeUndefined();
  });
});

import { useEffect } from 'react';

type ScreenLock = { release(): Promise<void> };
type WakeLockApi = { request(type: 'screen'): Promise<ScreenLock> };

/**
 * Keeps the screen on while `active` (for example, while cooking from a
 * recipe). Browsers release the lock when the page is hidden, so it is
 * requested again on return. Without the Wake Lock API nothing happens.
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    const api = (navigator as unknown as { wakeLock?: WakeLockApi }).wakeLock;
    if (!active || !api) return;
    let sentinel: ScreenLock | undefined;
    let stopped = false;
    const request = () => {
      if (document.visibilityState !== 'visible') return;
      api.request('screen').then(
        (lock) => {
          if (stopped) void lock.release().catch(() => undefined);
          else sentinel = lock;
        },
        () => undefined,
      );
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', request);
      void sentinel?.release().catch(() => undefined);
    };
  }, [active]);
}

import { withBrowserLease } from './browser-lease.js';

export function createWebSession(base: string, timeoutMs: number) {
  const key = `photos-auth:${base}`;
  const pendingKey = `${key}:renewal`;
  let pending = false;
  let writeFailed = false;

  return {
    async run<T>(operation: () => Promise<T>, requireLock: boolean) {
      if (globalThis.navigator?.locks) {
        return await navigator.locks.request(key, () => operation());
      }
      if (typeof window === 'undefined') return operation();
      return withBrowserLease(key, operation, timeoutMs, requireLock);
    },
    isPending() {
      try {
        return (
          (writeFailed && pending) ||
          window.localStorage.getItem(pendingKey) === '1'
        );
      } catch {
        return pending;
      }
    },
    markPending(value: boolean) {
      pending = value;
      try {
        if (value) window.localStorage.setItem(pendingKey, '1');
        else window.localStorage.removeItem(pendingKey);
        writeFailed = false;
      } catch {
        writeFailed = true;
      }
    },
  };
}

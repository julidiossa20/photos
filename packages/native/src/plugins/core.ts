import { Capacitor, type PluginListenerHandle } from '@capacitor/core';

export type NativeErrorCode =
  | 'cancelled'
  | 'permission_denied'
  | 'unavailable'
  | 'not_found'
  | 'invalid'
  | 'network'
  | 'tls'
  | 'dns'
  | 'unreachable'
  | 'auth'
  | 'server'
  | 'integrity'
  | 'storage_full';

const codes: readonly NativeErrorCode[] = [
  'cancelled',
  'permission_denied',
  'unavailable',
  'not_found',
  'invalid',
  'network',
  'tls',
  'dns',
  'unreachable',
  'auth',
  'server',
  'integrity',
  'storage_full',
];

export class NativeError extends Error {
  constructor(
    public code: NativeErrorCode,
    message = 'Esta función solo está disponible en la aplicación Android.',
  ) {
    super(message);
    this.name = 'NativeError';
  }
}

/** True inside the Android application (Capacitor native platform). */
export function isNative() {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/** Reads the contract error code of a rejected plugin call. */
export function nativeErrorCode(error: unknown): NativeErrorCode | undefined {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? (error as { code: unknown }).code
      : undefined;
  return typeof code === 'string' && (codes as readonly string[]).includes(code)
    ? (code as NativeErrorCode)
    : undefined;
}

export function unavailable(): Promise<never> {
  return Promise.reject(new NativeError('unavailable'));
}

// Plugins declare one typed overload per event; accept any of them here.
interface Listenable {
  addListener: (...args: never[]) => Promise<PluginListenerHandle>;
}
type AddListener = (
  event: string,
  handler: (data: unknown) => void,
) => Promise<PluginListenerHandle>;

/**
 * Subscribes to a plugin event and returns a synchronous unsubscribe that is
 * safe to call from React effect cleanups before registration completes.
 */
export function on<T>(
  plugin: Listenable,
  event: string,
  handler: (data: T) => void,
): () => void {
  let removed = false;
  let handle: PluginListenerHandle | undefined;
  (plugin.addListener as unknown as AddListener)
    .call(plugin, event, handler as (data: unknown) => void)
    .then((value) => {
      if (removed) void value.remove();
      else handle = value;
    })
    .catch(() => undefined);
  return () => {
    removed = true;
    void handle?.remove();
  };
}

export const events = { on };

import { ApiError, type Authentication } from '@photos/api-client';
import {
  isNative,
  NativeError,
  type NativeErrorCode,
  nativeErrorCode,
} from './plugins/core';
import { SecureSession } from './plugins/secureSession';
import { storedServerOrigin } from './server';

export type ApiStatus =
  | 'ok'
  | 'unavailable'
  | 'session-expired'
  | 'incompatible';
export const apiStatusEvent = 'photos-native-api-status';

export function reportApiStatus(status: ApiStatus) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(apiStatusEvent, { detail: status }));
}

const networkCodes: NativeErrorCode[] = [
  'network',
  'dns',
  'tls',
  'unreachable',
  'server',
];

/**
 * Wraps SecureSession.refresh so concurrent callers in this page share one
 * native call; native code serialises refreshes across the whole process.
 */
export function createNativeRefresh(
  plugin: Pick<typeof SecureSession, 'refresh'> = SecureSession,
) {
  let inFlight: Promise<{ accessToken: string }> | undefined;
  return () => {
    inFlight ??= plugin
      .refresh()
      .then(({ accessToken }) => {
        reportApiStatus('ok');
        return { accessToken };
      })
      .catch((error: unknown) => {
        const code = nativeErrorCode(error);
        if (code === 'auth' || code === 'not_found') {
          reportApiStatus('session-expired');
          throw new ApiError(
            401,
            'UNAUTHORIZED',
            'Tu sesión ha caducado. Vuelve a iniciar sesión.',
          );
        }
        if (code && networkCodes.includes(code)) {
          reportApiStatus('unavailable');
          throw new ApiError(
            503,
            'NETWORK_ERROR',
            'No pudimos conectar con el servidor. Vuelve a intentarlo.',
          );
        }
        throw error instanceof Error
          ? error
          : new NativeError('unavailable', 'No se pudo renovar la sesión.');
      })
      .finally(() => {
        inFlight = undefined;
      });
    return inFlight;
  };
}

/** Reports connectivity problems seen by API calls to the shared banner. */
export function observedFetch(fetcher?: typeof fetch) {
  const observed: typeof fetch = async (input, init) => {
    try {
      const response = await (fetcher ?? globalThis.fetch)(input, init);
      if (response.status === 426) reportApiStatus('incompatible');
      else if ([502, 503, 504].includes(response.status))
        reportApiStatus('unavailable');
      else reportApiStatus('ok');
      return response;
    } catch (error) {
      if (error instanceof TypeError) reportApiStatus('unavailable');
      throw error;
    }
  };
  return observed;
}

export const nativeTokenStore = {
  get: async () => (await SecureSession.read()).token,
  set: async (token: string) => SecureSession.write({ token }),
  clear: async () => SecureSession.remove(),
};

/** Server origin used by the API clients inside the Android app. */
export let nativeServerOrigin: string | undefined;

/**
 * Client options for `createApi`: same-origin proxy on the web, and the
 * runtime server with native refresh inside the Android app.
 */
export async function apiClientOptions(prefix: string): Promise<{
  baseUrl: string;
  auth: Authentication;
  fetch?: typeof fetch;
}> {
  if (!isNative()) return { baseUrl: prefix, auth: { kind: 'web' } };
  nativeServerOrigin = (await storedServerOrigin()) ?? undefined;
  return {
    // Without a confirmed server every request fails and the app opens setup.
    baseUrl: (nativeServerOrigin ?? 'https://server.invalid') + prefix,
    auth: {
      kind: 'android',
      store: nativeTokenStore,
      refresh: createNativeRefresh(),
    },
    fetch: observedFetch(),
  };
}

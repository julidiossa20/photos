import type { ApiFailure } from '@photos/shared';
import { ApiError, httpMessages } from './errors.js';
export function createTransport(
  base: string,
  channel: 'web' | 'android',
  timeoutMs: number,
  fetcher: typeof fetch,
  getAccessToken: () => string | undefined,
) {
  async function send<T>(
    path: string,
    options: RequestInit = {},
    signal?: AbortSignal,
    deadline = timeoutMs,
    parse?: (response: Response) => Promise<T>,
  ): Promise<T> {
    const accessToken = getAccessToken();
    const timeout = AbortSignal.timeout(deadline);
    const headers = new Headers(options.headers);
    if (
      options.body !== undefined &&
      !(options.body instanceof FormData) &&
      !headers.has('Content-Type')
    )
      headers.set('Content-Type', 'application/json');
    if (
      channel === 'web' &&
      options.method &&
      !['GET', 'HEAD', 'OPTIONS'].includes(options.method)
    )
      headers.set('X-CSRF-Protection', '1');
    if (
      channel === 'android' &&
      accessToken &&
      /^\/(?:users|media|albums|takeout|family|auth\/sessions)(?:[/?]|$)/.test(
        path,
      )
    ) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const response = await fetcher(base + path, {
      ...options,
      headers,
      credentials: channel === 'web' ? 'same-origin' : 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: requestSignal,
    }).catch((error: unknown) => {
      if (requestSignal.aborted && requestSignal.reason === timeout.reason)
        throw new ApiError(
          408,
          'REQUEST_TIMEOUT',
          'El servidor tardó demasiado en responder. Vuelve a intentarlo.',
        );
      if (!requestSignal.aborted && error instanceof TypeError)
        throw new ApiError(
          503,
          'NETWORK_ERROR',
          'No pudimos conectar con el servidor. Vuelve a intentarlo.',
        );
      throw error;
    });
    if (!response.ok) {
      const body: Partial<ApiFailure> | null = await response
        .json()
        .catch(() => null);
      throw new ApiError(
        response.status,
        body?.error?.code ?? 'HTTP_ERROR',
        body?.error?.message ??
          httpMessages[response.status] ??
          'No se pudo completar la solicitud.',
        body?.error?.requestId,
        body?.error?.issues,
      );
    }
    return response.status === 204
      ? (undefined as T)
      : parse
        ? parse(response)
        : (response.json() as Promise<T>);
  }

  return send;
}

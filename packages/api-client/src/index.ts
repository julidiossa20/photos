import type {
  AndroidTokens,
  ApiFailure,
  Login,
  Registration,
  UserProfile,
} from '@photos/shared';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public requestId?: string,
  ) {
    super(message);
  }
}
export interface SecureTokenStore {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}
export type Authentication =
  | { kind: 'web' }
  | { kind: 'android'; store: SecureTokenStore };
interface ClientOptions {
  baseUrl: string;
  auth: Authentication;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export function createApi({
  baseUrl,
  auth,
  timeoutMs = 8000,
  fetch: fetcher = globalThis.fetch,
}: ClientOptions) {
  let accessToken: string | undefined;
  let refreshInFlight: Promise<void> | undefined;
  let sessionVersion = 0;
  let changes: Promise<void> = Promise.resolve();
  const base = baseUrl.replace(/\/+$/, '');

  async function send<T>(
    path: string,
    options: RequestInit = {},
    signal?: AbortSignal,
  ): Promise<T> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const headers = new Headers(options.headers);
    if (options.body !== undefined)
      headers.set('Content-Type', 'application/json');
    if (auth.kind === 'web' && options.method === 'POST')
      headers.set('X-CSRF-Protection', '1');
    if (auth.kind === 'android' && accessToken && path.startsWith('/users/')) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
    const response = await fetcher(base + path, {
      ...options,
      headers,
      credentials: auth.kind === 'web' ? 'same-origin' : 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) {
      const body: Partial<ApiFailure> | null = await response
        .json()
        .catch(() => null);
      throw new ApiError(
        response.status,
        body?.error?.code ?? 'HTTP_ERROR',
        body?.error?.message ?? 'No se pudo completar la solicitud.',
        body?.error?.requestId,
      );
    }
    return response.status === 204
      ? (undefined as T)
      : (response.json() as Promise<T>);
  }

  function post<T>(
    action: string,
    body?: Login | Registration | { refreshToken: string },
  ) {
    return send<T>(`/auth/${auth.kind}/${action}`, {
      method: 'POST',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  function exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const run = changes.then(async () => {
      if (auth.kind === 'web' && globalThis.navigator?.locks) {
        return navigator.locks.request(`photos-auth:${base}`, () =>
          operation(),
        );
      }
      return operation();
    });
    changes = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function acceptTokens(tokens: AndroidTokens) {
    if (auth.kind !== 'android') return;
    try {
      await auth.store.set(tokens.refreshToken);
      accessToken = tokens.accessToken;
    } catch (error) {
      accessToken = undefined;
      await post<void>('logout', { refreshToken: tokens.refreshToken }).catch(
        () => undefined,
      );
      throw error;
    }
  }

  function renew(version: number) {
    refreshInFlight ??= exclusive(async () => {
      if (version !== sessionVersion) return;
      if (auth.kind === 'web') {
        if (globalThis.navigator?.locks) {
          try {
            await send<UserProfile>('/users/me');
            return;
          } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 401)
              throw error;
          }
        }
        await post<void>('refresh');
      } else {
        const refreshToken = await auth.store.get();
        if (!refreshToken)
          throw new ApiError(401, 'UNAUTHORIZED', 'Inicia sesión.');
        try {
          await acceptTokens(
            await post<AndroidTokens>('refresh', { refreshToken }),
          );
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) {
            accessToken = undefined;
            await auth.store.clear();
          }
          throw error;
        }
      }
      sessionVersion++;
    }).finally(() => {
      refreshInFlight = undefined;
    });
    return refreshInFlight;
  }

  return {
    register: (body: Registration) => post<void>('register', body),
    login: (body: Login) =>
      exclusive(async () => {
        if (auth.kind === 'android')
          await acceptTokens(await post<AndroidTokens>('login', body));
        else await post<void>('login', body);
        sessionVersion++;
      }),
    logout: () =>
      exclusive(async () => {
        if (auth.kind === 'android') {
          const refreshToken = await auth.store.get();
          if (refreshToken) await post<void>('logout', { refreshToken });
          accessToken = undefined;
          await auth.store.clear();
        } else await post<void>('logout');
        sessionVersion++;
      }),
    async me(signal?: AbortSignal) {
      const version = sessionVersion;
      try {
        return await send<UserProfile>('/users/me', {}, signal);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
      }
      signal?.throwIfAborted();
      await waitFor(renew(version), signal);
      return send<UserProfile>('/users/me', {}, signal);
    },
  };
}

function waitFor<T>(work: Promise<T>, signal?: AbortSignal) {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

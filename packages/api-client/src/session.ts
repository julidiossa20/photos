import type {
  AndroidTokens,
  Login,
  Registration,
  UserProfile,
} from '@photos/shared';
import { ApiError } from './errors.js';
import { createTransport } from './transport.js';
import {
  retryWhileBusy,
  sendWithProgress,
  type UploadProgress,
} from './upload.js';
import { createWebSession } from './web-session.js';
export interface SecureTokenStore {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}
export type Authentication =
  | { kind: 'web' }
  | {
      kind: 'android';
      store: SecureTokenStore;
      /**
       * Native single-flight refresh shared with background work. It rotates
       * the stored refresh token itself and rejects with a 401 ApiError when
       * the session is no longer valid.
       */
      refresh?: () => Promise<{ accessToken: string }>;
    };
export interface ClientOptions {
  baseUrl: string;
  auth: Authentication;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export function createSession({
  baseUrl,
  auth,
  timeoutMs = 8000,
  fetch: fetcher = globalThis.fetch,
}: ClientOptions) {
  let accessToken: string | undefined;
  let refreshInFlight: Promise<void> | undefined;
  let sessionVersion = 0;
  let familyContext: string | undefined;
  let familyRequests = new AbortController();
  let changes: Promise<void> = Promise.resolve();
  const base = baseUrl.replace(/\/+$/, '');
  const webSession =
    auth.kind === 'web' ? createWebSession(base, timeoutMs) : undefined;

  function contextualUrl(path: string) {
    if (!familyContext) return base + path;
    return (
      base +
      path +
      (path.includes('?') ? '&' : '?') +
      new URLSearchParams({ _context: familyContext })
    );
  }

  const send = createTransport(
    base,
    auth.kind,
    timeoutMs,
    fetcher,
    () => accessToken,
  );

  function post<T>(
    action: string,
    body?: Login | Registration | { refreshToken: string },
  ) {
    return send<T>(`/auth/${auth.kind}/${action}`, {
      method: 'POST',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  function exclusive<T>(
    operation: () => Promise<T>,
    requireLock = false,
  ): Promise<T> {
    const run = changes.then(() =>
      webSession ? webSession.run(operation, requireLock) : operation(),
    );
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
      await auth.store.clear().catch(() => undefined);
      await post<void>('logout', { refreshToken: tokens.refreshToken }).catch(
        () => undefined,
      );
      throw error;
    }
  }

  function restartSession() {
    return new ApiError(401, 'SESSION_REOPEN', 'Vuelve a iniciar sesión.');
  }

  function rejectedBeforeRotation(error: unknown) {
    return error instanceof ApiError && [401, 403, 429].includes(error.status);
  }

  function renew(version: number) {
    refreshInFlight ??= exclusive(async () => {
      if (version !== sessionVersion) return;
      if (auth.kind === 'web') {
        if (typeof window !== 'undefined' || globalThis.navigator?.locks) {
          try {
            await send<UserProfile>('/users/me');
            return;
          } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 401)
              throw error;
          }
        }
        if (webSession?.isPending()) throw restartSession();
        webSession?.markPending(true);
        try {
          await post<void>('refresh');
        } catch (error) {
          if (rejectedBeforeRotation(error)) {
            webSession?.markPending(false);
            throw error;
          }
          // The server may have committed the rotation before the response was lost.
          await post<void>('logout').catch(() => undefined);
          throw restartSession();
        }
        webSession?.markPending(false);
      } else if (auth.refresh) {
        accessToken = undefined;
        accessToken = (await auth.refresh()).accessToken;
      } else {
        const refreshToken = await auth.store.get();
        if (!refreshToken)
          throw new ApiError(401, 'UNAUTHORIZED', 'Inicia sesión.');
        // A restart while this request is in flight must never replay the old token.
        await auth.store.clear();
        accessToken = undefined;
        let tokens: AndroidTokens;
        try {
          tokens = await post<AndroidTokens>('refresh', { refreshToken });
        } catch (error) {
          if (rejectedBeforeRotation(error)) {
            if (error instanceof ApiError && error.status !== 401) {
              await auth.store.set(refreshToken);
            }
            throw error;
          }
          await post<void>('logout', { refreshToken }).catch(() => undefined);
          throw restartSession();
        }
        await acceptTokens(tokens);
      }
      sessionVersion++;
    }, true).finally(() => {
      refreshInFlight = undefined;
    });
    return refreshInFlight;
  }

  async function authenticated<T>(
    path: string,
    options: RequestInit,
    signal?: AbortSignal,
    deadline?: number,
    parse?: (response: Response) => Promise<T>,
  ) {
    const version = sessionVersion;
    if (familyContext && path !== '/family') {
      const headers = new Headers(options.headers);
      headers.set('X-Photos-Context', familyContext);
      options = { ...options, headers };
      signal = signal
        ? AbortSignal.any([signal, familyRequests.signal])
        : familyRequests.signal;
    }
    try {
      return await send<T>(path, options, signal, deadline, parse);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
    }
    signal?.throwIfAborted();
    await waitFor(renew(version), signal);
    return send<T>(path, options, signal, deadline, parse);
  }

  /** Same session, context and CSRF rules as `authenticated`, with upload progress. */
  async function authenticatedUpload<T>(
    path: string,
    body: Blob,
    headers: Record<string, string>,
    signal?: AbortSignal,
    onProgress?: UploadProgress,
  ) {
    const version = sessionVersion;
    const prepared = () => {
      const result = new Headers(headers);
      if (auth.kind === 'web') result.set('X-CSRF-Protection', '1');
      else if (accessToken)
        result.set('Authorization', `Bearer ${accessToken}`);
      if (familyContext) result.set('X-Photos-Context', familyContext);
      return result;
    };
    if (familyContext)
      signal = signal
        ? AbortSignal.any([signal, familyRequests.signal])
        : familyRequests.signal;
    const attempt = async () => {
      try {
        return await sendWithProgress<T>(
          base + path,
          body,
          prepared(),
          signal,
          onProgress,
        );
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
      }
      signal?.throwIfAborted();
      await waitFor(renew(version), signal);
      return sendWithProgress<T>(
        base + path,
        body,
        prepared(),
        signal,
        onProgress,
      );
    };
    return retryWhileBusy(attempt, signal, () =>
      onProgress?.(0, body.size, true),
    );
  }

  return {
    authenticated,
    authenticatedUpload,
    contextualUrl,
    getFamilyContext: () => familyContext,
    baseUrl,
    suspendFamilyRequests() {
      familyRequests.abort();
    },
    setFamilyContext(context?: string) {
      if (familyContext === context) return;
      familyRequests.abort();
      familyRequests = new AbortController();
      familyContext = context;
    },
    register: (body: Registration) => post<void>('register', body),
    login: (body: Login) =>
      exclusive(async () => {
        if (auth.kind === 'android')
          await acceptTokens(await post<AndroidTokens>('login', body));
        else {
          await post<void>('login', body);
          webSession?.markPending(false);
        }
        sessionVersion++;
      }),
    logout: () =>
      exclusive(async () => {
        if (auth.kind === 'android') {
          const refreshToken = await auth.store.get();
          if (refreshToken) await post<void>('logout', { refreshToken });
          accessToken = undefined;
          await auth.store.clear();
        } else {
          await post<void>('logout');
          webSession?.markPending(false);
        }
        sessionVersion++;
      }),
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

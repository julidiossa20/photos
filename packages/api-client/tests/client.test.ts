import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi } from '../src/index.js';

const success = { id: 'public-id', name: 'Ada' };
afterEach(() => vi.unstubAllGlobals());
describe('Cliente Fetch', () => {
  it('explica un 413 del proxy aunque la respuesta no sea JSON', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response('<html>413</html>', { status: 413 }),
    );
    const api = createApi({ baseUrl: '/api/v1', auth: { kind: 'web' }, fetch });
    await expect(
      api.home('/recipes', { method: 'POST', body: '{}' }),
    ).rejects.toMatchObject({
      status: 413,
      message: expect.stringContaining('demasiado grande'),
    });
  });
  it('envía un File sin convertirlo a JSON y conserva la protección web', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (url, options) => {
      const headers = new Headers(options?.headers);
      expect(url).toBe('/api/v1/media/upload');
      expect(headers.get('content-type')).toBe('application/octet-stream');
      expect(headers.get('x-csrf-protection')).toBe('1');
      expect(headers.get('x-photos-filename')).toBe('ni%C3%B1a.png');
      expect(headers.get('x-photos-size')).toBe('5');
      expect(options?.body).toBe(file);
      return Response.json(
        { id: 'media', snapshotPending: false },
        { status: 201 },
      );
    });
    const file = new File(['bytes'], 'niña.png');
    const api = createApi({ baseUrl: '/api/v1', auth: { kind: 'web' }, fetch });
    expect(await api.uploadFile(file, 'upload-id')).toEqual({
      id: 'media',
      snapshotPending: false,
    });
  });
  it('espera su turno y reintenta la subida cuando hay dos cargas en curso', async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(
          Response.json(
            { error: { code: 'UPLOAD_BUSY', message: 'Hay dos cargas.' } },
            { status: 429, headers: { 'Retry-After': '2' } },
          ),
        )
        .mockResolvedValueOnce(
          Response.json(
            { id: 'media', snapshotPending: false },
            { status: 201 },
          ),
        );
      const api = createApi({
        baseUrl: '/api/v1',
        auth: { kind: 'web' },
        fetch,
      });
      const upload = api.uploadFile(new File(['x'], 'a.png'), 'upload-id');
      await vi.advanceTimersByTimeAsync(3000);
      await expect(upload).resolves.toEqual({
        id: 'media',
        snapshotPending: false,
      });
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it('no reintenta otros errores de subida', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json(
        { error: { code: 'RATE_LIMITED', message: 'Espera.' } },
        { status: 429 },
      ),
    );
    const api = createApi({ baseUrl: '/api/v1', auth: { kind: 'web' }, fetch });
    await expect(
      api.uploadFile(new File(['x'], 'a.png'), 'upload-id'),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('renueva una sola vez cuando dos solicitudes no están autenticadas', async () => {
    let current = false;
    const fetch = vi.fn<typeof globalThis.fetch>(async (url, options) => {
      if (String(url).endsWith('/refresh')) {
        expect(new Headers(options?.headers).get('x-csrf-protection')).toBe(
          '1',
        );
        current = true;
        return new Response(null, { status: 204 });
      }
      return current
        ? Response.json(success)
        : new Response(null, { status: 401 });
    });
    const api = createApi({ baseUrl: '/api/v1', auth: { kind: 'web' }, fetch });
    expect(await Promise.all([api.me(), api.me()])).toEqual([success, success]);
    expect(
      fetch.mock.calls.filter(([url]) => String(url).endsWith('/refresh')),
    ).toHaveLength(1);
  });

  it('persiste solo el refresh token Android y usa Bearer al reintentar', async () => {
    const store = {
      get: vi.fn(async () => 'stored'),
      set: vi.fn(async () => {}),
      clear: vi.fn(async () => {}),
    };
    const fetch = vi.fn<typeof globalThis.fetch>(async (url, options) => {
      if (String(url).endsWith('/refresh')) {
        expect(options?.body).toBe(JSON.stringify({ refreshToken: 'stored' }));
        expect(options?.credentials).toBe('omit');
        return Response.json({
          accessToken: 'access',
          refreshToken: 'rotated',
        });
      }
      return new Headers(options?.headers).get('authorization') ===
        'Bearer access'
        ? Response.json(success)
        : new Response(null, { status: 401 });
    });
    const api = createApi({
      baseUrl: 'https://api.example.test/api/v1',
      auth: { kind: 'android', store },
      fetch,
    });
    expect(await api.me()).toEqual(success);
    expect(store.set).toHaveBeenCalledWith('rotated');
  });

  it('propaga errores HTTP con el identificador de petición', async () => {
    const fetch = vi.fn(async () =>
      Response.json(
        {
          error: {
            code: 'INVALID_INPUT',
            message: 'Revisa los datos',
            requestId: 'rid',
          },
        },
        { status: 400 },
      ),
    );
    const api = createApi({ baseUrl: '/api/v1', auth: { kind: 'web' }, fetch });
    await expect(
      api.login({ email: 'a@example.test', password: 'xx' }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_INPUT',
      requestId: 'rid',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('permite cancelar una petición externa', async () => {
    const fetch: typeof globalThis.fetch = async (_url, init) => {
      init?.signal?.throwIfAborted();
      return Response.json(success);
    };
    const api = createApi({ baseUrl: '/api/v1', auth: { kind: 'web' }, fetch });
    await expect(api.me(AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('coordina dos pestañas con Web Locks y consulta el perfil antes de rotar', async () => {
    let tail: Promise<unknown> = Promise.resolve();
    vi.stubGlobal('navigator', {
      locks: {
        request: (_key: string, operation: () => Promise<unknown>) => {
          const current = tail.then(operation);
          tail = current.catch(() => undefined);
          return current;
        },
      },
    });
    let authorized = false;
    const fetch = vi.fn<typeof globalThis.fetch>(async (url) => {
      if (String(url).endsWith('/refresh')) {
        authorized = true;
        return new Response(null, { status: 204 });
      }
      return authorized
        ? Response.json(success)
        : new Response(null, { status: 401 });
    });
    const tab = () =>
      createApi({ baseUrl: '/api/v1', auth: { kind: 'web' }, fetch });
    expect(await Promise.all([tab().me(), tab().me()])).toEqual([
      success,
      success,
    ]);
    expect(
      fetch.mock.calls.filter(([url]) => String(url).endsWith('/refresh')),
    ).toHaveLength(1);
  });

  it('explica un fallo de conexión sin reenviar la solicitud', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new TypeError('Failed to fetch');
    });
    const api = createApi({ baseUrl: '/api/v1', auth: { kind: 'web' }, fetch });
    await expect(api.me()).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: 'No pudimos conectar con el servidor. Vuelve a intentarlo.',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('evita repetir una renovación web cuya respuesta se perdió', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (url) => {
      if (String(url).endsWith('/refresh'))
        throw new TypeError('conexión perdida');
      if (String(url).endsWith('/logout'))
        return new Response(null, { status: 204 });
      return new Response(null, { status: 401 });
    });
    const api = createApi({ baseUrl: '/api/v1', auth: { kind: 'web' }, fetch });
    await expect(api.me()).rejects.toMatchObject({ code: 'SESSION_REOPEN' });
    await expect(api.me()).rejects.toMatchObject({ code: 'SESSION_REOPEN' });
    expect(
      fetch.mock.calls.filter(([url]) => String(url).endsWith('/refresh')),
    ).toHaveLength(1);
    expect(
      fetch.mock.calls.some(([url]) => String(url).endsWith('/logout')),
    ).toBe(true);
  });

  it('permite iniciar sesión pero evita rotaciones simultáneas sin APIs de coordinación', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('indexedDB', undefined);
    const fetch = vi.fn<typeof globalThis.fetch>(
      async (url) =>
        new Response(null, {
          status: String(url).endsWith('/login') ? 204 : 401,
        }),
    );
    const api = createApi({ baseUrl: '/api/v1', auth: { kind: 'web' }, fetch });
    await expect(api.me()).rejects.toThrow('coordinar la renovación');
    expect(
      fetch.mock.calls.some(([url]) => String(url).endsWith('/refresh')),
    ).toBe(false);
    await api.login({ email: 'ada@example.test', password: 'passphrase' });
  });

  it('encola el cierre de sesión Android hasta guardar el token rotado', async () => {
    let token: string | null = 'anterior';
    const waiting = Promise.withResolvers<Response>();
    const started = Promise.withResolvers<void>();
    const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
      if (String(url).endsWith('/refresh')) {
        expect(token).toBeNull();
        started.resolve();
        return waiting.promise;
      }
      if (String(url).endsWith('/logout')) {
        expect(init?.body).toBe(JSON.stringify({ refreshToken: 'rotado' }));
        return new Response(null, { status: 204 });
      }
      return new Headers(init?.headers).get('authorization')
        ? Response.json(success)
        : new Response(null, { status: 401 });
    });
    const store = {
      get: async () => token,
      set: async (value: string) => {
        token = value;
      },
      clear: async () => {
        token = null;
      },
    };
    const api = createApi({
      baseUrl: 'https://api.example.test/api/v1',
      auth: { kind: 'android', store },
      fetch,
    });
    const profile = api.me().catch(() => undefined);
    await started.promise;
    const logout = api.logout();
    waiting.resolve(
      Response.json({ refreshToken: 'rotado', accessToken: 'nuevo' }),
    );
    await Promise.all([profile, logout]);
    expect(token).toBeNull();
  });

  it('Android no transmite un token cuando no puede retirarlo del almacenamiento seguro', async () => {
    const store = {
      get: async () => 'anterior',
      set: async () => {},
      clear: async () => {
        throw new Error('Keystore no disponible');
      },
    };
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response(null, { status: 401 }),
    );
    const api = createApi({
      baseUrl: 'https://api.example.test/api/v1',
      auth: { kind: 'android', store },
      fetch,
    });
    await expect(api.me()).rejects.toThrow('Keystore no disponible');
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://api.example.test/api/v1/users/me',
    ]);
  });

  it('Android delega la renovación en el almacén nativo y reintenta con el token nuevo', async () => {
    const store = {
      get: vi.fn(async () => 'refresco'),
      set: vi.fn(async () => {}),
      clear: vi.fn(async () => {}),
    };
    const refresh = vi.fn(async () => ({ accessToken: 'nativo' }));
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) =>
      new Headers(init?.headers).get('Authorization') === 'Bearer nativo'
        ? Response.json({ id: 'u1' })
        : new Response(null, { status: 401 }),
    );
    const api = createApi({
      baseUrl: 'https://api.example.test/api/v1',
      auth: { kind: 'android', store, refresh },
      fetch,
    });
    await Promise.all([api.me(), api.me()]);
    await api.familyStatus().catch(() => undefined);
    expect(refresh).toHaveBeenCalledOnce();
    expect(store.get).not.toHaveBeenCalled();
    expect(store.clear).not.toHaveBeenCalled();
    expect(
      fetch.mock.calls.some(([url]) =>
        String(url).endsWith('/auth/android/refresh'),
      ),
    ).toBe(false);
    expect(
      new Headers(fetch.mock.calls.at(-1)?.[1]?.headers).get('Authorization'),
    ).toBe('Bearer nativo');
  });
});

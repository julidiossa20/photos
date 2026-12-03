import { describe, expect, it, vi } from 'vitest';
import { createApi } from '../src/index.js';

const success = { id: 'public-id', name: 'Ada' };
describe('Cliente Fetch', () => {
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
});

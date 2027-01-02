// @vitest-environment jsdom
import { ApiError } from '@photos/api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectivityState } from './components/ConnectivityBanner';
import { visibleModules } from './components/ModuleNav';
import {
  claimColdStart,
  moduleOf,
  pickModule,
  readLastModule,
  rememberModule,
  startDestination,
} from './modules';
import { apiStatusEvent, createNativeRefresh } from './nativeApi';
import { NativeError } from './plugins/core';
import { validateServerOrigin } from './server';
import { updateCheckDue, updateDecision, updateInterval } from './updates';

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('origen del servidor', () => {
  it('acepta solo un origen https y lo normaliza', () => {
    expect(validateServerOrigin(' https://Fotos.Example.com/ ')).toEqual({
      ok: true,
      origin: 'https://fotos.example.com',
    });
    expect(validateServerOrigin('https://fotos.example.com:8443')).toEqual({
      ok: true,
      origin: 'https://fotos.example.com:8443',
    });
  });
  it.each([
    ['', 'Escribe la dirección'],
    ['fotos.example.com', 'dirección completa'],
    ['http://fotos.example.com', 'https://'],
    ['https://ana:clave@fotos.example.com', 'usuario ni contraseña'],
    ['https://fotos.example.com/api', 'sin rutas'],
    ['https://fotos.example.com/?a=1', 'sin rutas'],
    ['https://fotos.example.com#x', 'sin rutas'],
  ])('rechaza %j', (input, message) => {
    const check = validateServerOrigin(input);
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.message).toContain(message);
  });
});

describe('actualizaciones', () => {
  const manifest = { versionCode: 12, minSupportedVersionCode: 10 };
  it('obliga solo por debajo del mínimo admitido', () => {
    expect(updateDecision(9, manifest)).toBe('required');
    expect(updateDecision(10, manifest)).toBe('optional');
    expect(updateDecision(12, manifest)).toBe('none');
    expect(updateDecision(13, manifest)).toBe('none');
  });
  it('consulta una vez al día salvo con una actualización obligatoria', () => {
    const at = 1_000_000;
    expect(updateCheckDue(at, undefined)).toBe(true);
    expect(updateCheckDue(at + 1000, { at, required: false })).toBe(false);
    expect(updateCheckDue(at + updateInterval, { at, required: false })).toBe(
      true,
    );
    expect(updateCheckDue(at + 1000, { at, required: true })).toBe(true);
    expect(updateCheckDue(at - 1, { at, required: false })).toBe(true);
  });
});

describe('módulos', () => {
  it('identifica el módulo de cada ruta del paquete', () => {
    expect(moduleOf('/library/albums')).toBe('photos');
    expect(moduleOf('/documents/')).toBe('documents');
    expect(moduleOf('/home/bills')).toBe('home');
    expect(moduleOf('/auth/')).toBe('settings');
    expect(moduleOf('/documentsx')).toBe('photos');
  });
  it('recupera el último módulo autorizado y si no el primero permitido', () => {
    expect(pickModule('home', ['photos', 'home'])).toBe('home');
    expect(pickModule('home', ['photos'])).toBe('photos');
    expect(pickModule('otro', ['documents'])).toBe('documents');
    expect(pickModule(null, [])).toBe('settings');
    expect(pickModule(null, undefined)).toBe('photos');
  });
  it('recuerda el módulo por servidor y no guarda Configuración', () => {
    rememberModule('documents', 'https://a.example');
    rememberModule('settings', 'https://a.example');
    expect(readLastModule('https://a.example')).toBe('documents');
    expect(readLastModule('https://b.example')).toBeNull();
  });
  it('decide el destino del arranque', () => {
    const base = { coldStart: true, last: 'home' };
    expect(
      startDestination({ ...base, pathname: '/', server: undefined }),
    ).toBe('/auth/');
    expect(
      startDestination({ ...base, pathname: '/auth/', server: undefined }),
    ).toBeUndefined();
    expect(
      startDestination({ ...base, pathname: '/', server: 'https://a' }),
    ).toBe('/home/');
    expect(
      startDestination({
        ...base,
        pathname: '/',
        server: 'https://a',
        coldStart: false,
      }),
    ).toBeUndefined();
    expect(
      startDestination({
        ...base,
        pathname: '/',
        server: 'https://a',
        last: 'photos',
      }),
    ).toBeUndefined();
    expect(
      startDestination({ ...base, pathname: '/library', server: 'https://a' }),
    ).toBeUndefined();
  });
  it('reconoce solo el primer arranque del proceso', () => {
    expect(claimColdStart()).toBe(true);
    expect(claimColdStart()).toBe(false);
  });
  it('muestra solo los módulos autorizados y Configuración', () => {
    expect(visibleModules(['home'])).toEqual(['home', 'settings']);
    expect(visibleModules(undefined)).toEqual(['photos', 'settings']);
  });
});

describe('renovación nativa', () => {
  it('comparte una sola llamada nativa entre peticiones simultáneas', async () => {
    let finish!: (value: { accessToken: string; expiresAt: number }) => void;
    const refresh = vi.fn(
      () =>
        new Promise<{ accessToken: string; expiresAt: number }>((resolve) => {
          finish = resolve;
        }),
    );
    const renew = createNativeRefresh({ refresh });
    const first = renew();
    const second = renew();
    finish({ accessToken: 'nuevo', expiresAt: 1 });
    await expect(Promise.all([first, second])).resolves.toEqual([
      { accessToken: 'nuevo' },
      { accessToken: 'nuevo' },
    ]);
    expect(refresh).toHaveBeenCalledOnce();
    const again = renew();
    finish({ accessToken: 'otro', expiresAt: 2 });
    await again;
    expect(refresh).toHaveBeenCalledTimes(2);
  });
  it('convierte una sesión rechazada en 401 y avisa de la caducidad', async () => {
    const seen: string[] = [];
    const listener = (event: Event) =>
      seen.push((event as CustomEvent<string>).detail);
    window.addEventListener(apiStatusEvent, listener);
    const renew = createNativeRefresh({
      refresh: () => Promise.reject(new NativeError('auth', 'caducada')),
    });
    const failure = await renew().catch((error: unknown) => error);
    window.removeEventListener(apiStatusEvent, listener);
    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).status).toBe(401);
    expect(seen).toEqual(['session-expired']);
  });
  it('distingue un servidor inaccesible de una sesión caducada', async () => {
    const renew = createNativeRefresh({
      refresh: () => Promise.reject(new NativeError('dns', 'sin DNS')),
    });
    const failure = await renew().catch((error: unknown) => error);
    expect((failure as ApiError).status).toBe(503);
  });
});

describe('aviso de conectividad', () => {
  const online = { connected: true, type: 'cellular' as const };
  it('prioriza la falta de red sobre el resto', () => {
    expect(
      connectivityState({
        network: { connected: false, type: 'none' },
        api: 'session-expired',
        pending: 3,
        waitingNetwork: true,
      }),
    ).toBe('offline');
  });
  it('explica sesión, servidor, Wi-Fi y pendientes', () => {
    const base = { network: online, pending: 0, waitingNetwork: false };
    expect(connectivityState({ ...base, api: 'session-expired' })).toBe(
      'expired',
    );
    expect(connectivityState({ ...base, api: 'unavailable' })).toBe('server');
    expect(
      connectivityState({
        ...base,
        api: 'ok',
        pending: 2,
        waitingNetwork: true,
      }),
    ).toBe('wifi');
    expect(connectivityState({ ...base, api: 'ok', pending: 2 })).toBe(
      'pending',
    );
    expect(connectivityState({ ...base, api: 'ok' })).toBe('online');
  });
});

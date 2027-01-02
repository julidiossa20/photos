import { API_PREFIX } from '@photos/shared';
import { isNative } from './plugins/core';
import { PhotosDevice, type ProbeError } from './plugins/photosDevice';
import { SecureSession } from './plugins/secureSession';

export type OriginCheck =
  | { ok: true; origin: string }
  | { ok: false; message: string };

/** Accepts only an https origin without credentials, path, query or fragment. */
export function validateServerOrigin(input: string): OriginCheck {
  const value = input.trim();
  if (!value)
    return { ok: false, message: 'Escribe la dirección del servidor.' };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return {
      ok: false,
      message:
        'Escribe una dirección completa, por ejemplo https://fotos.ejemplo.com.',
    };
  }
  if (url.protocol !== 'https:')
    return { ok: false, message: 'La dirección debe empezar por https://.' };
  if (url.username || url.password)
    return {
      ok: false,
      message: 'La dirección no puede incluir usuario ni contraseña.',
    };
  if (
    (url.pathname !== '/' && url.pathname !== '') ||
    url.search ||
    url.hash ||
    /[?#]/.test(value)
  )
    return {
      ok: false,
      message: 'Escribe solo el dominio, sin rutas ni parámetros.',
    };
  return { ok: true, origin: url.origin };
}

export const probeMessages: Record<ProbeError | 'api', string> = {
  dns: 'No encontramos ese servidor. Revisa la dirección o tu conexión (DNS).',
  tls: 'El certificado del servidor no es de confianza para este dispositivo.',
  unreachable: 'El servidor no está disponible. Comprueba la red o la VPN.',
  timeout: 'Se agotó el tiempo de espera. Vuelve a intentarlo.',
  http: 'El servidor respondió, pero no parece un servidor Photos disponible.',
  api: 'El servidor responde, pero no acepta la aplicación Android. Pide a la administración que revise el origen permitido.',
};

export function healthUrl(origin: string) {
  return `${origin}${API_PREFIX}/health`;
}

/**
 * Checks the server natively first (to tell DNS/TLS/timeouts apart) and then
 * from the WebView, which also validates CORS. No credentials are sent.
 */
export async function probeServerOrigin(
  origin: string,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const url = healthUrl(origin);
  const probe = await PhotosDevice.probeServer({ url }).catch(() => ({
    ok: false as const,
    error: 'unreachable' as const,
  }));
  if (!probe.ok)
    return {
      ok: false,
      message: probeMessages[probe.error ?? 'unreachable'],
    };
  try {
    const response = await fetcher(url, {
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    const body: unknown = await response.json().catch(() => null);
    if (
      response.ok &&
      typeof body === 'object' &&
      body !== null &&
      (body as { status?: unknown }).status === 'ok'
    )
      return { ok: true };
    return { ok: false, message: probeMessages.http };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof DOMException && error.name === 'TimeoutError'
          ? probeMessages.timeout
          : probeMessages.api,
    };
  }
}

export function defaultServerOrigin(): string | undefined {
  const value = import.meta.env.VITE_ANDROID_API_ORIGIN;
  if (typeof value !== 'string' || !value) return;
  const check = validateServerOrigin(value);
  return check.ok ? check.origin : undefined;
}

let fixedServer = false;

/** True once storedServerOrigin() found a server fixed by the build: it cannot be changed. */
export function serverIsFixed() {
  return fixedServer;
}

/** The server the user confirmed on this device (or the one fixed by the build), if any. */
export async function storedServerOrigin(): Promise<string | null> {
  if (!isNative()) return null;
  try {
    const { origin, fixed } = await SecureSession.getServer();
    fixedServer = Boolean(fixed && origin);
    if (!origin) return null;
    const check = validateServerOrigin(origin);
    return check.ok ? check.origin : null;
  } catch {
    return null;
  }
}

/**
 * Saves the server. Native code clears the session, transfer queue and backup
 * state of the previous server, so callers confirm with the user first.
 */
export async function saveServerOrigin(origin: string) {
  await SecureSession.setServer({ origin });
}

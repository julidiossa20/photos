import { Capacitor, registerPlugin } from '@capacitor/core';
import { API_PREFIX } from '@photos/shared';
import { ApiError, createApi } from '@photos/api-client';

interface SecureSessionPlugin {
  read(): Promise<{ token: string | null }>;
  write(options: { token: string }): Promise<void>;
  remove(): Promise<void>;
}
const storage = registerPlugin<SecureSessionPlugin>('SecureSession');

export const android = Capacitor.getPlatform() === 'android';
export const api = createApi({
  baseUrl: android
    ? import.meta.env.VITE_ANDROID_API_ORIGIN + API_PREFIX
    : API_PREFIX,
  auth: android
    ? {
        kind: 'android',
        store: {
          get: async () => (await storage.read()).token,
          set: async (token) => storage.write({ token }),
          clear: async () => storage.remove(),
        },
      }
    : { kind: 'web' },
});

export function errorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'La solicitud se interrumpió. Inténtalo de nuevo.';
}

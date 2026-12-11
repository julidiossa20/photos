import { Capacitor, registerPlugin } from '@capacitor/core';
import { ApiError, createApi } from '@photos/api-client';
import { API_PREFIX } from '@photos/shared';

interface SecureSessionPlugin {
  read(): Promise<{ token: string | null }>;
  write(options: { token: string }): Promise<void>;
  remove(): Promise<void>;
}
const storage = registerPlugin<SecureSessionPlugin>('SecureSession');

export const android = Capacitor.getPlatform() === 'android';
let effectiveAdmin = false;
export function setEffectiveFamily(admin: boolean) {
  effectiveAdmin = admin;
}
export async function changeLibraryMode(admin: boolean) {
  await api.setFamilyMode(admin);
  window.location.assign('/library');
}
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

export function libraryCapabilities() {
  return {
    manage: effectiveAdmin,
    contribute: true,
    ownContributions: !effectiveAdmin,
  };
}
export const canManageLibrary = () => effectiveAdmin;

export function libraryRouteAllowed(path: string, search: string) {
  if (effectiveAdmin) return true;
  if (
    [
      '/library/organize',
      '/library/tags',
      '/library/storage',
      '/library/control',
    ].includes(path)
  )
    return false;
  if (path === '/library') {
    const params = new URLSearchParams(search);
    if (
      ['review', 'need', 'import', 'unorganized'].some((key) => params.has(key))
    )
      return false;
    const view = params.get('view');
    if (view && view !== 'library' && view !== 'favorites') return false;
  }
  return true;
}

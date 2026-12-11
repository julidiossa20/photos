import { Capacitor, registerPlugin } from '@capacitor/core';
import { ApiError, createApi } from '@photos/api-client';
import { API_PREFIX, type FamilyRole, familyRoleSchema } from '@photos/shared';

interface SecureSessionPlugin {
  read(): Promise<{ token: string | null }>;
  write(options: { token: string }): Promise<void>;
  remove(): Promise<void>;
}
const storage = registerPlugin<SecureSessionPlugin>('SecureSession');

export const android = Capacitor.getPlatform() === 'android';
export const selectedLibrary = () =>
  sessionStorage.getItem('photos-library-kind') === 'family'
    ? 'family'
    : 'private';
export function selectedFamilyRole(): FamilyRole | null {
  if (selectedLibrary() === 'private') return null;
  const parsed = familyRoleSchema.safeParse(
    sessionStorage.getItem('photos-family-role'),
  );
  return parsed.success ? parsed.data : 'reader';
}
export function selectLibrary(role?: FamilyRole) {
  sessionStorage.setItem('photos-library-kind', role ? 'family' : 'private');
  if (role) sessionStorage.setItem('photos-family-role', role);
  else sessionStorage.removeItem('photos-family-role');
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
  library: selectedLibrary,
});

export function errorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'La solicitud se interrumpió. Inténtalo de nuevo.';
}

export const canManageLibrary = () =>
  selectedLibrary() !== 'family' || selectedFamilyRole() === 'administrator';

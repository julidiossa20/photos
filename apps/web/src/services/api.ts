import { Capacitor, registerPlugin } from '@capacitor/core';
import { ApiError, createApi } from '@photos/api-client';
import { API_PREFIX } from '@photos/shared';
import { showFieldErrors } from '@photos/ui/formFeedback';
import { inputErrorMessage } from '@photos/ui/useFormErrors';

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
export const familyContextEvent = 'photos-family-context-change';
const familyContextReload = 'photos-family-context-reload';

export function reloadLibraryContext() {
  api.suspendFamilyRequests();
  try {
    sessionStorage.setItem(familyContextReload, '1');
    window.history.replaceState(null, '');
    window.location.reload();
  } catch {
    window.location.replace('/library');
  }
}

export async function changeLibraryMode(admin: boolean, userId?: string) {
  await api.setFamilyMode(admin, userId);
  try {
    localStorage.setItem(
      familyContextEvent,
      String(performance.timeOrigin + performance.now()),
    );
  } catch {
    // The current tab still discards its entire library on navigation.
  }
  reloadLibraryContext();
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
  if (!(error instanceof ApiError))
    return 'La solicitud se interrumpió. Inténtalo de nuevo.';
  return inputErrorMessage(error) ?? error.message;
}

/** Marks the controls the server rejected and focuses the first one. */
export function serverFieldErrors(
  form: HTMLFormElement | null,
  error: unknown,
): Record<string, string> {
  if (!form || !(error instanceof ApiError) || error.status !== 400) return {};
  return showFieldErrors(form, error.issues ?? []);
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
      '/library/presentations',
      '/library/tags',
      '/library/storage',
      '/library/control',
      '/library/moderation',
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

export async function restoreLibraryRoute(signal: AbortSignal) {
  try {
    if (!sessionStorage.getItem(familyContextReload)) return true;
  } catch {
    return true;
  }
  const { pathname, search } = window.location;
  const query = new URLSearchParams(search);
  let allowed = libraryRouteAllowed(pathname, search);
  if (allowed) {
    const viewer = /^\/library\/([a-f\d-]{36})\/?$/i.exec(pathname)?.[1];
    const folder =
      /^\/library\/albums\/folders\/([^/]+)\/?$/.exec(pathname)?.[1] ??
      (pathname === '/library' ? query.get('folder') : null);
    const album = pathname === '/library' ? query.get('album') : null;
    try {
      if (viewer) await api.getMedia(viewer, signal);
      if (folder) await api.listOrganization({ folderId: folder }, signal);
      if (album) await api.getAlbum(album, signal);
    } catch (failure) {
      if (
        !(failure instanceof ApiError) ||
        ![400, 403, 404].includes(failure.status)
      )
        throw failure;
      allowed = false;
    }
  }
  signal.throwIfAborted();
  sessionStorage.removeItem(familyContextReload);
  return allowed;
}

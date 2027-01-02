import type { ApplicationId } from '@photos/shared';

export type ModuleId = ApplicationId | 'settings';
export const moduleOrder: readonly ApplicationId[] = [
  'photos',
  'documents',
  'home',
];
export const modulePaths: Record<ModuleId, string> = {
  photos: '/library',
  documents: '/documents/',
  home: '/home/',
  settings: '/auth/?view=settings',
};
export const moduleLabels: Record<ModuleId, string> = {
  photos: 'Photos',
  documents: 'Documentos',
  home: 'Hogar',
  settings: 'Configuración',
};

const lastKey = 'photos-native-last-module';
const startedKey = 'photos-native-started';

/** Module that owns a same-origin path inside the Android bundle. */
export function moduleOf(pathname: string): ModuleId {
  if (/^\/documents(?:\/|$)/.test(pathname)) return 'documents';
  if (/^\/home(?:\/|$)/.test(pathname)) return 'home';
  if (/^\/auth(?:\/|$)/.test(pathname)) return 'settings';
  return 'photos';
}

/** The remembered module when authorised, otherwise the first allowed one. */
export function pickModule(
  last: string | null | undefined,
  allowed: readonly ApplicationId[] | undefined,
): ModuleId {
  const permitted = allowed ?? ['photos'];
  const remembered = moduleOrder.find((id) => id === last);
  if (remembered && permitted.includes(remembered)) return remembered;
  return moduleOrder.find((id) => permitted.includes(id)) ?? 'settings';
}

function storageKey(origin: string | undefined) {
  return `${lastKey}:${origin ?? ''}`;
}

export function rememberModule(id: ModuleId, origin: string | undefined) {
  if (id === 'settings') return;
  try {
    localStorage.setItem(storageKey(origin), id);
  } catch {
    // Without storage the app simply opens Photos next time.
  }
}

export function readLastModule(origin: string | undefined) {
  try {
    return localStorage.getItem(storageKey(origin));
  } catch {
    return null;
  }
}

/**
 * Decides where a cold start of the Android app goes: server setup when no
 * server is confirmed, or the last used module when the app opened at "/".
 */
export function startDestination({
  pathname,
  coldStart,
  server,
  last,
}: {
  pathname: string;
  coldStart: boolean;
  server: string | undefined;
  last: string | null;
}): string | undefined {
  if (!server) return moduleOf(pathname) === 'settings' ? undefined : '/auth/';
  if (!coldStart || pathname !== '/') return;
  const target = pickModule(last, moduleOrder);
  return target === 'photos' ? undefined : modulePaths[target];
}

/** True only for the first page of this app process (sessionStorage resets). */
export function claimColdStart() {
  try {
    if (sessionStorage.getItem(startedKey)) return false;
    sessionStorage.setItem(startedKey, '1');
    return true;
  } catch {
    return false;
  }
}

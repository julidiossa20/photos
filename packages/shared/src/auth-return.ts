import type { ApplicationId } from './ecosystem.js';

const maxReturnLength = 2048;
const localBase = 'https://return.invalid';
const areas: [RegExp, ApplicationId | 'portal'][] = [
  [/^\/(?:library|dashboard|help|profile)(?:\/|$)/, 'photos'],
  [/^\/documents(?:\/|$)/, 'documents'],
  [/^\/home(?:\/|$)/, 'home'],
  [/^\/auth(?:\/|$)/, 'portal'],
];

function area(path: string) {
  return areas.find(([pattern]) => pattern.test(path))?.[1];
}

/**
 * Accepts only paths of the family applications, or absolute URLs of the
 * given origin, and returns them as a normalized same-origin path.
 */
export function safeReturnPath(
  value: unknown,
  origin?: string,
): string | undefined {
  if (typeof value !== 'string' || !value || value.length > maxReturnLength)
    return;
  if (/[\p{Cc}\\]/u.test(value)) return;
  let url: URL;
  try {
    if (value.startsWith('/')) {
      if (value.startsWith('//')) return;
      url = new URL(value, localBase);
      if (url.origin !== localBase) return;
    } else {
      if (!origin) return;
      url = new URL(value);
      if (
        url.origin !== origin ||
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password
      )
        return;
    }
  } catch {
    return;
  }
  if (!area(url.pathname)) return;
  return url.pathname + url.search + url.hash;
}

export function returnApplication(path: string | undefined) {
  const owner = path ? area(path) : undefined;
  return owner === 'portal' ? undefined : owner;
}

export function signInUrl(returnTo?: string, view?: 'register') {
  const query = new URLSearchParams();
  if (view) query.set('view', view);
  const destination = safeReturnPath(returnTo);
  if (destination) query.set('return', destination);
  const search = query.toString();
  return search ? `/auth/?${search}` : '/auth/';
}

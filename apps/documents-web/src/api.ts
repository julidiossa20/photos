import { createApi } from '@photos/api-client';
import { API_PREFIX } from '@photos/shared';

export const api = createApi({ baseUrl: API_PREFIX, auth: { kind: 'web' } });
export const contextEvent = 'photos-family-context-change';

export function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'La operación no pudo completarse.';
}

export function json(method: string, value: unknown): RequestInit {
  return { method, body: JSON.stringify(value) };
}

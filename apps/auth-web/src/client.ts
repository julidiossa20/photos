import { createApi } from '@photos/api-client';
import { API_PREFIX } from '@photos/shared';

export const api = createApi({ baseUrl: API_PREFIX, auth: { kind: 'web' } });
export const errorMessage = (cause: unknown) =>
  cause instanceof Error ? cause.message : 'La operación no pudo completarse.';

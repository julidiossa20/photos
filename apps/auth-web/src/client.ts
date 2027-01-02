import { createApi } from '@photos/api-client';
import { apiClientOptions } from '@photos/native';
import { API_PREFIX } from '@photos/shared';

export const api = createApi(await apiClientOptions(API_PREFIX));
export const errorMessage = (cause: unknown) =>
  cause instanceof Error ? cause.message : 'La operación no pudo completarse.';

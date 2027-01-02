import { createApi } from '@photos/api-client';
import { apiClientOptions } from '@photos/native';
import { API_PREFIX } from '@photos/shared';
import { inputErrorMessage } from '@photos/ui/useFormErrors';

export const api = createApi(await apiClientOptions(API_PREFIX));
export const contextEvent = 'photos-family-context-change';

export function message(error: unknown) {
  return (
    inputErrorMessage(error) ??
    (error instanceof Error
      ? error.message
      : 'La operación no pudo completarse.')
  );
}

export function json(method: string, value: unknown): RequestInit {
  return { method, body: JSON.stringify(value) };
}

import type { ApiFailure } from '@photos/shared';
export class ApiError extends Error {
  /** Seconds announced by a 429 Retry-After header, when readable. */
  retryAfter?: number;
  constructor(
    public status: number,
    public code: string,
    message: string,
    public requestId?: string,
    public issues?: NonNullable<ApiFailure['error']['issues']>,
  ) {
    super(message);
  }
}
export const httpMessages: Partial<Record<number, string>> = {
  400: 'Revisa los datos introducidos y vuelve a intentarlo.',
  401: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
  403: 'Tu cuenta no tiene permiso para esta acción.',
  404: 'El elemento ya no está disponible.',
  413: 'La solicitud es demasiado grande. Prueba con un archivo más pequeño.',
  422: 'Revisa los datos introducidos y vuelve a intentarlo.',
  429: 'Se han enviado demasiadas solicitudes. Espera un momento.',
  502: 'El servidor no está disponible en este momento.',
  503: 'El servidor no está disponible en este momento.',
  504: 'El servidor tardó demasiado en responder. Vuelve a intentarlo.',
};

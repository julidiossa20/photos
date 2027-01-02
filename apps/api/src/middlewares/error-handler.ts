import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from 'pino';
import { HttpError } from '../common/errors.js';

export const notFound: RequestHandler = (_req, _res, next) =>
  next(new HttpError(404, 'NOT_FOUND', 'Ruta no encontrada.'));

// Server-side diagnostics only: query text, parameters and driver details are never logged.
export function describe(error: unknown) {
  if (!(error instanceof Error)) return { errorType: typeof error };
  const code =
    (error as { code?: unknown; driverError?: { code?: unknown } }).driverError
      ?.code ?? (error as { code?: unknown }).code;
  return {
    errorType: error.name,
    errorMessage: error.message.slice(0, 500),
    ...(typeof code === 'string' ? { errorCode: code } : {}),
    stack: error.stack
      ?.split('\n')
      .filter((line) => line.trimStart().startsWith('at '))
      .slice(0, 12)
      .join('\n'),
  };
}

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, _req, res, next) => {
    if (res.headersSent) return next(error);
    let known = error instanceof HttpError ? error : undefined;
    if (!known && typeof error === 'object' && error && 'type' in error) {
      if (error.type === 'entity.too.large')
        known = new HttpError(
          413,
          'PAYLOAD_TOO_LARGE',
          'Petición demasiado grande.',
        );
      if (error.type === 'entity.parse.failed')
        known = new HttpError(400, 'INVALID_JSON', 'JSON inválido.');
      if (
        error.type === 'encoding.unsupported' ||
        error.type === 'charset.unsupported'
      ) {
        known = new HttpError(
          415,
          'UNSUPPORTED_MEDIA',
          'Codificación no admitida.',
        );
      }
    }
    const requestId: unknown = res.locals.requestId;
    if (!known)
      logger.error({ requestId, ...describe(error) }, 'Error interno');
    res.status(known?.status ?? 500).json({
      error: {
        code: known?.code ?? 'INTERNAL_ERROR',
        message: known?.message ?? 'Ocurrió un error interno.',
        requestId,
        ...(known?.issues?.length ? { issues: known.issues } : {}),
      },
    });
  };
}

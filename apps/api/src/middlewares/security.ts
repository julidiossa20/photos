import type { RequestHandler } from 'express';
import { HttpError } from '../common/errors.js';
import type { Config } from '../config/env.js';

export function secureTransport(config: Config): RequestHandler {
  return (req, _res, next) => {
    if (config.NODE_ENV === 'production' && !req.secure) {
      return next(new HttpError(403, 'HTTPS_REQUIRED', 'Usa HTTPS.'));
    }
    next();
  };
}

export function csrf(config: Config): RequestHandler {
  return (req, _res, next) => {
    const origin = req.get('origin');
    if (
      !origin ||
      !config.WEB_ORIGINS.includes(origin) ||
      req.get('x-csrf-protection') !== '1'
    ) {
      return next(
        new HttpError(
          403,
          'CSRF_REJECTED',
          'Origen o cabecera de seguridad inválidos.',
        ),
      );
    }
    next();
  };
}

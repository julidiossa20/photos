import type { RequestHandler } from 'express';
import { HttpError } from '../common/errors.js';
import { type Config, isLocalProduction } from '../config/env.js';

export function secureTransport(
  config: Config,
  allowLocalBrowser = true,
): RequestHandler {
  const localProduction =
    allowLocalBrowser && isLocalProduction(config.WEB_ORIGINS);
  return (req, _res, next) => {
    const localBrowser =
      localProduction &&
      req.hostname === 'localhost' &&
      req.get('authorization') === undefined;
    if (config.NODE_ENV === 'production' && !req.secure && !localBrowser) {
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

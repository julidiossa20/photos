import type { Options } from 'express-rate-limit';
import { rateLimit } from 'express-rate-limit';
import { HttpError } from '../common/errors.js';

export function createRateLimiter(options: {
  windowMs: number;
  limit: number;
  keyGenerator?: Options['keyGenerator'];
}) {
  return rateLimit({
    ...options,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(
        new HttpError(
          429,
          'RATE_LIMITED',
          'Espera antes de volver a intentarlo.',
        ),
      ),
  });
}

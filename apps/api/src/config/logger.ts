import pino from 'pino';
import type { Config } from './env.js';

export function createLogger(level: Config['LOG_LEVEL']) {
  return pino({
    level,
    redact: {
      paths: [
        'authorization',
        'cookie',
        'password',
        'passwordHash',
        'accessToken',
        'refreshToken',
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
      ],
      remove: true,
    },
  });
}

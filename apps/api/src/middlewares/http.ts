import { API_PREFIX } from '@photos/shared';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import type { Express } from 'express';
import express from 'express';
import helmet from 'helmet';
import proxyaddr from 'proxy-addr';
import type { Config } from '../config/env.js';
import { createRateLimiter } from './rate-limit.js';

export function configureHttp(app: Express, config: Config) {
  const allowedOrigins = new Set([
    ...config.WEB_ORIGINS,
    ...config.ANDROID_ORIGINS,
  ]);
  app.disable('x-powered-by');
  if (config.TRUSTED_PROXIES.length)
    app.set('trust proxy', proxyaddr.compile(config.TRUSTED_PROXIES));

  app.use(
    helmet({
      strictTransportSecurity:
        config.NODE_ENV === 'production' ? undefined : false,
    }),
  );
  app.use(createRateLimiter({ windowMs: 60_000, limit: 300 }));
  app.use(
    cors({
      origin: (origin, callback) =>
        callback(null, origin !== undefined && allowedOrigins.has(origin)),
      credentials: true,
      methods: ['GET', 'POST', 'PATCH'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-CSRF-Protection',
        'X-Photos-Filename',
        'X-Photos-Upload-Id',
        'X-Photos-Size',
      ],
    }),
  );
  app.use(API_PREFIX, (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '16kb' }));
  app.use(cookieParser());
}

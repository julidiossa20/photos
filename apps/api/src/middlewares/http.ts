import { API_PREFIX } from '@photos/shared';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import type { Express } from 'express';
import express from 'express';
import helmet from 'helmet';
import proxyaddr from 'proxy-addr';
import type { Config } from '../config/env.js';
import { createRateLimiter } from './rate-limit.js';

const derivativePath = new RegExp(
  `^${API_PREFIX}/(?:family/)?media/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/derivatives/(?:thumbnail|preview)/?$`,
  'i',
);
const recipePath = new RegExp(
  `^${API_PREFIX}/home/recipes(?:/[0-9a-f-]{36})?/?$`,
  'i',
);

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
  const apiLimit = createRateLimiter({ windowMs: 60_000, limit: 300 });
  const derivativeLimit = createRateLimiter({ windowMs: 60_000, limit: 1200 });
  app.use((req, res, next) => {
    const derivative =
      (req.method === 'GET' || req.method === 'HEAD') &&
      derivativePath.test(req.path);
    return (derivative ? derivativeLimit : apiLimit)(req, res, next);
  });
  app.use(
    cors({
      origin: (origin, callback) =>
        callback(null, origin !== undefined && allowedOrigins.has(origin)),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-CSRF-Protection',
        'X-Photos-Filename',
        'X-Photos-Upload-Id',
        'X-Photos-Size',
        'X-Photos-Folder-Id',
        'X-Photos-Folder-More',
        'X-Photos-Context',
        'Upload-Offset',
        'Range',
        'If-Range',
      ],
      exposedHeaders: [
        'Upload-Offset',
        'Retry-After',
        'Content-Range',
        'Content-Disposition',
        'ETag',
      ],
    }),
  );
  app.use(API_PREFIX, (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  const json = express.json({ limit: '16kb' });
  const metadataBatchJson = express.json({ limit: '32kb' });
  const homeJson = express.json({ limit: '96kb' });
  const recipeJson = express.json({ limit: '448kb' });
  const archiveManifestJson = express.json({ limit: '208kb' });
  app.use((req, res, next) => {
    if (['POST', 'PATCH'].includes(req.method) && recipePath.test(req.path))
      return recipeJson(req, res, next);
    if (
      req.path.startsWith(`${API_PREFIX}/home/`) &&
      ['POST', 'PATCH'].includes(req.method)
    )
      return homeJson(req, res, next);
    if (req.method === 'POST') {
      const path = req.path
        .replace(/\/$/, '')
        .replace(`${API_PREFIX}/family/`, `${API_PREFIX}/`);
      if (path === `${API_PREFIX}/takeout/archive/prepare`)
        return archiveManifestJson(req, res, next);
      if (path === `${API_PREFIX}/media/metadata/batch`)
        return metadataBatchJson(req, res, next);
    }
    return json(req, res, next);
  });
  app.use(cookieParser());
}

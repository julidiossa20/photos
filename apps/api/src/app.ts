import { API_PREFIX } from '@photos/shared';
import express from 'express';
import type { DataSource } from 'typeorm';
import type { Config } from './config/env.js';
import { createLogger } from './config/logger.js';
import { mountApiDocs } from './docs/routes.js';
import { errorHandler, notFound } from './middlewares/error-handler.js';
import { configureHttp } from './middlewares/http.js';
import { requestLog } from './middlewares/request-log.js';
import { albumRoutes } from './modules/albums/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { authService } from './modules/auth/service.js';
import { healthRoutes } from './modules/health/routes.js';
import { mediaRoutes } from './modules/media/routes.js';
import { storageSettings } from './modules/storage/settings.js';
import { usersRoutes } from './modules/users/routes.js';

export function createApp(config: Config, db: DataSource) {
  const app = express();
  const logger = createLogger(config.LOG_LEVEL);
  const auth = authService(db, config);

  app.use(requestLog(logger));
  configureHttp(app, config);

  const storage = storageSettings(config);
  app.use(API_PREFIX, healthRoutes(db, storage));
  if (storage) {
    app.use(`${API_PREFIX}/media`, mediaRoutes(db, auth, config, storage));
    app.use(`${API_PREFIX}/albums`, albumRoutes(db, auth, config));
  }
  app.use(`${API_PREFIX}/auth`, authRoutes(auth, config));
  app.use(`${API_PREFIX}/users`, usersRoutes(auth, config));
  mountApiDocs(app, config);

  app.use(notFound);
  app.use(errorHandler(logger));
  return { app, logger };
}

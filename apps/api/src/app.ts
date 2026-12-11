import { API_PREFIX } from '@photos/shared';
import express from 'express';
import type { DataSource } from 'typeorm';
import { HttpError } from './common/errors.js';
import type { Config } from './config/env.js';
import { createLogger } from './config/logger.js';
import { mountApiDocs } from './docs/routes.js';
import { errorHandler, notFound } from './middlewares/error-handler.js';
import { configureHttp } from './middlewares/http.js';
import { requestLog } from './middlewares/request-log.js';
import { albumRoutes } from './modules/albums/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { authService } from './modules/auth/service.js';
import { familyRoutes } from './modules/family/routes.js';
import { scopedDatabase } from './modules/family/scope.js';
import { healthRoutes } from './modules/health/routes.js';
import { takeoutRoutes } from './modules/imports/routes.js';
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
  const familyDb = scopedDatabase(db);
  app.use(
    `${API_PREFIX}/takeout`,
    takeoutRoutes(familyDb, auth, config, storage, db),
  );
  app.use(
    `${API_PREFIX}/family/takeout`,
    takeoutRoutes(familyDb, auth, config, storage, db, true),
  );
  app.use(API_PREFIX, healthRoutes(db, storage));
  if (storage) {
    app.use(
      `${API_PREFIX}/media`,
      mediaRoutes(familyDb, auth, config, storage, db),
    );
    app.use(`${API_PREFIX}/albums`, albumRoutes(familyDb, auth, config, db));
    app.use(
      `${API_PREFIX}/family/media`,
      mediaRoutes(familyDb, auth, config, storage, db, true),
    );
    app.use(
      `${API_PREFIX}/family/albums`,
      albumRoutes(familyDb, auth, config, db, true),
    );
  } else {
    app.use([`${API_PREFIX}/media`, `${API_PREFIX}/albums`], () => {
      throw new HttpError(
        503,
        'MEDIA_NOT_CONFIGURED',
        'El almacenamiento multimedia no está activado en este servidor. En desarrollo, abre Photos con Docker.',
      );
    });
  }
  app.use(`${API_PREFIX}/family`, familyRoutes(db, auth, config, storage));
  app.use(`${API_PREFIX}/auth`, authRoutes(auth, config));
  app.use(`${API_PREFIX}/users`, usersRoutes(db, auth, config));
  mountApiDocs(app, config);

  app.use(notFound);
  app.use(errorHandler(logger));
  return { app, logger };
}

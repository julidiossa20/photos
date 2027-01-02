import { ecosystemRoutes } from '@photos/auth-api';
import { homeRoutes } from '@photos/home-api';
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
import { csrf, secureTransport } from './middlewares/security.js';
import { albumRoutes } from './modules/albums/routes.js';
import { androidBuilder } from './modules/android/builder/index.js';
import {
  androidReleases,
  androidReleasesDirectory,
  releasePolicy,
} from './modules/android/releases.js';
import { androidRoutes } from './modules/android/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { authService } from './modules/auth/service.js';
import {
  authenticate,
  currentUser,
} from './modules/auth/session-middleware.js';
import { mountDocuments } from './modules/documents/integration.js';
import {
  applicationAccessMode,
  effectiveContext,
} from './modules/family/identity.js';
import { familyRoutes } from './modules/family/routes.js';
import {
  currentFamily,
  familyContext,
  lockFamily,
  scopedDatabase,
} from './modules/family/scope.js';
import { healthRoutes } from './modules/health/routes.js';
import { takeoutRoutes } from './modules/imports/routes.js';
import { mediaRoutes } from './modules/media/routes.js';
import { storageSettings } from './modules/storage/settings.js';
import { uploadRoutes } from './modules/uploads/routes.js';
import { usersRoutes } from './modules/users/routes.js';

export function createApp(config: Config, db: DataSource) {
  const app = express();
  const logger = createLogger(config.LOG_LEVEL);
  const auth = authService(db, config);

  app.use(requestLog(logger));
  configureHttp(app, config);

  const storage = storageSettings(config);
  const familyDb = scopedDatabase(db);
  const cookieWriteProtection: express.RequestHandler = (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) && !req.get('authorization'))
      return csrf(config)(req, res, next);
    next();
  };
  app.use(
    `${API_PREFIX}/auth/applications`,
    secureTransport(config),
    authenticate(auth),
    cookieWriteProtection,
    ecosystemRoutes({
      db,
      error: (status, code, message) => new HttpError(status, code, message),
      lock: lockFamily,
      async context(connection, locals) {
        const context = await effectiveContext(connection, locals);
        const authenticated = currentUser(locals).id;
        return {
          owner: context.owner,
          authenticated,
          actor: context.target ?? authenticated,
          accessMode: applicationAccessMode(context),
          contextId: context.contextId,
        };
      },
    }),
  );
  app.use(
    `${API_PREFIX}/home`,
    secureTransport(config),
    authenticate(auth),
    cookieWriteProtection,
    familyContext(db, 'home'),
    homeRoutes({
      db: familyDb,
      scope() {
        const scope = currentFamily();
        if (!scope)
          throw new HttpError(403, 'FAMILY_ACCESS_DENIED', 'Acceso denegado.');
        return scope;
      },
      error: (status, code, message, issues) =>
        new HttpError(status, code, message, issues),
    }),
  );
  app.use(
    `${API_PREFIX}/documents`,
    mountDocuments(familyDb, db, auth, config, storage),
  );
  app.use(
    `${API_PREFIX}/takeout`,
    takeoutRoutes(familyDb, auth, config, storage, db),
  );
  app.use(
    `${API_PREFIX}/family/takeout`,
    takeoutRoutes(familyDb, auth, config, storage, db),
  );
  app.use(API_PREFIX, healthRoutes(db, storage));
  app.use(
    `${API_PREFIX}/uploads`,
    uploadRoutes(db, familyDb, auth, config, storage),
  );
  const builder = androidBuilder(db, auth, config);
  const releasesDirectory = androidReleasesDirectory(config);
  const releases = releasesDirectory
    ? androidReleases(
        releasesDirectory,
        releasePolicy(config, builder.identity),
      )
    : undefined;
  app.use(`${API_PREFIX}/android/builder`, builder.routes(releases));
  app.use(`${API_PREFIX}/android`, androidRoutes(auth, config, releases));
  if (storage) {
    app.use(
      `${API_PREFIX}/media`,
      mediaRoutes(familyDb, auth, config, storage, db),
    );
    app.use(`${API_PREFIX}/albums`, albumRoutes(familyDb, auth, config, db));
    app.use(
      `${API_PREFIX}/family/media`,
      mediaRoutes(familyDb, auth, config, storage, db),
    );
    app.use(
      `${API_PREFIX}/family/albums`,
      albumRoutes(familyDb, auth, config, db),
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
  app.use(`${API_PREFIX}/auth`, authRoutes(auth, config, db));
  app.use(`${API_PREFIX}/users`, usersRoutes(db, auth, config));
  mountApiDocs(app, config);

  app.use(notFound);
  app.use(errorHandler(logger));
  return { app, logger };
}

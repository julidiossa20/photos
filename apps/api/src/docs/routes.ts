import { API_PREFIX } from '@photos/shared';
import type { Express } from 'express';
import helmet from 'helmet';
import swagger from 'swagger-ui-express';
import type { Config } from '../config/env.js';
import { openApi } from './openapi.js';

export function mountApiDocs(app: Express, config: Config) {
  const specPath = `${API_PREFIX}/openapi.json`;
  app.get(specPath, (_req, res) => res.json(openApi));
  app.use(
    `${API_PREFIX}/docs`,
    helmet.contentSecurityPolicy({
      useDefaults: true,
      directives: {
        'style-src': ["'self'", "'unsafe-inline'"],
        'upgrade-insecure-requests':
          config.NODE_ENV === 'production' ? [] : null,
      },
    }),
    swagger.serve,
    swagger.setup(undefined, {
      swaggerOptions: {
        url: specPath,
        validatorUrl: null,
      },
    }),
  );
}

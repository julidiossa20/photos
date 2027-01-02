import {
  type AndroidDeployedRevision,
  androidApplicationIdSchema,
} from '@photos/shared';
import type { DataSource } from 'typeorm';
import type { Config } from '../../../config/env.js';
import type { AuthService } from '../../auth/service.js';
import type { AndroidReleases } from '../releases.js';
import { androidBuilderRoutes } from './routes.js';
import {
  builderService,
  type DeploymentInfo,
  type PublishedRelease,
} from './service.js';
import { postgresBuilderStore } from './store.js';

const revisionPattern = /^[0-9a-f]{40}$/i;
const branchPattern = /^(?!.*\.\.)(?!\/)[A-Za-z0-9._/-]{1,128}(?<![/.])$/;

/**
 * What the deployment knows about itself: the public origin (WEB_ORIGINS)
 * and, when the platform provides them, the deployed commit and branch
 * (APP_REVISION / APP_BRANCH). Invalid values are ignored.
 */
export function deploymentInfo(
  config: Pick<Config, 'WEB_ORIGINS'>,
  env: NodeJS.ProcessEnv = process.env,
): DeploymentInfo {
  const revision = env.APP_REVISION?.trim() ?? '';
  const branch = env.APP_BRANCH?.trim().replace(/^refs\/heads\//, '') ?? '';
  const deployed: AndroidDeployedRevision = {
    revision: revisionPattern.test(revision) ? revision.toLowerCase() : null,
    branch:
      branchPattern.test(branch) && !revisionPattern.test(branch)
        ? branch
        : null,
  };
  const appId = androidApplicationIdSchema.safeParse(env.ANDROID_APP_ID ?? '');
  return {
    origin:
      config.WEB_ORIGINS.find((origin) => origin.startsWith('https://')) ??
      null,
    deployed,
    configuredApplicationId: appId.success ? appId.data : undefined,
  };
}

/**
 * Identity store for the releases policy outside the HTTP server (command
 * line). Same service and rules as the routes.
 */
export function androidIdentityStore(
  db: DataSource,
  config: Pick<Config, 'WEB_ORIGINS'>,
  env: NodeJS.ProcessEnv = process.env,
  published: () => Promise<PublishedRelease | undefined> = async () =>
    undefined,
) {
  return builderService({
    store: postgresBuilderStore(db),
    published,
    deployment: deploymentInfo(config, env),
  }).releaseIdentity;
}

/**
 * Android identity and build computer backed by PostgreSQL. `identity` is
 * passed to the releases policy; `routes` mounts the HTTP interface once the
 * releases folder is known.
 */
export function androidBuilder(
  db: DataSource,
  auth: AuthService,
  config: Config,
  env: NodeJS.ProcessEnv = process.env,
) {
  let releases: AndroidReleases | undefined;
  const service = builderService({
    store: postgresBuilderStore(db),
    published: async () => releases?.current(),
    deployment: deploymentInfo(config, env),
  });
  return {
    service,
    identity: service.releaseIdentity,
    routes(current: AndroidReleases | undefined) {
      releases = current;
      return androidBuilderRoutes(auth, config, service, current);
    },
  };
}

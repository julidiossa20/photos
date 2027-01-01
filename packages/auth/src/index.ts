import { applicationIds, type ApplicationId } from '@photos/shared';
import type { DataSource, EntityManager } from 'typeorm';

export type ApplicationAccessMode = 'administrator' | 'profile' | 'member';

export async function lockFamily(
  manager: Pick<EntityManager, 'query'>,
  owner: string,
) {
  await manager.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('photos.family:' || $1::text, 0))",
    [owner],
  );
}

export async function allowedApplications(
  db: Pick<DataSource, 'query'>,
  user: string,
  mode: ApplicationAccessMode,
): Promise<ApplicationId[]> {
  if (mode === 'administrator') return [...applicationIds];
  const rows: { application: ApplicationId; enabled: boolean }[] =
    await db.query(
      'SELECT application,enabled FROM public.application_access WHERE user_id=$1',
      [user],
    );
  const access = new Map(
    rows.map(({ application, enabled }) => [application, enabled]),
  );
  // Members and an administrator's personal profile get Photos unless it was
  // explicitly revoked; every other application needs an explicit grant.
  return applicationIds.filter(
    (application) => access.get(application) ?? application === 'photos',
  );
}

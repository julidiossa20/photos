import { AsyncLocalStorage } from 'node:async_hooks';
import type { FamilyRole } from '@photos/shared';
import type { RequestHandler } from 'express';
import type { DataSource, EntityManager, QueryRunner } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import { currentUser } from '../auth/session-middleware.js';

type FamilyScope = {
  owner: string;
  actor: string;
  role: FamilyRole;
  epoch: string;
  session: string;
  intake: boolean;
  write: boolean;
  adminOnly: boolean;
};
const requestScope = new AsyncLocalStorage<FamilyScope>();
export const currentFamily = () => requestScope.getStore();
export const libraryOwner = (locals: Record<string, unknown>) =>
  currentFamily()?.owner ?? currentUser(locals).id;

const forbidden = () =>
  new HttpError(
    403,
    'FAMILY_ACCESS_DENIED',
    'Tu cuenta no tiene permiso para esta acción en la biblioteca familiar.',
  );

export function requireFamilyAdministrator() {
  const scope = currentFamily();
  if (!scope) return;
  if (scope.role !== 'administrator') throw forbidden();
  scope.adminOnly = true;
}

const effectiveMember = `SELECT membership.library_id AS owner,
  CASE WHEN membership.role = 'administrator' AND session.family_admin_mode THEN 'administrator' ELSE 'reader' END AS role,
  account.authorization_epoch::text AS epoch
  FROM public.family_members membership JOIN public.libraries library ON library.id = membership.library_id
  JOIN public.users account ON account.id = membership.user_id
  JOIN public.sessions session ON session.user_id = account.id
  WHERE library.personal_owner IS NULL AND membership.user_id = $1 AND session.id = $2
    AND session.revoked_at IS NULL AND session.expires_at > now() AND membership.accepted
    AND account.state = 'active' AND NOT account.password_temporary`;

export function familyContext(db: DataSource): RequestHandler {
  return async (req, res, next) => {
    const actor = currentUser(res.locals).id;
    const session = String(res.locals.sessionId);
    const [member]: Pick<FamilyScope, 'owner' | 'role' | 'epoch'>[] =
      await db.query(effectiveMember, [actor, session]);
    if (!member) throw forbidden();
    const write = req.method !== 'GET' && req.method !== 'HEAD';
    const base = req.baseUrl.toLowerCase();
    const path = req.path.toLowerCase().replace(/\/$/, '') || '/';
    const media = base.endsWith('/media');
    const albums = base.endsWith('/albums');
    const intake = media && req.method === 'POST' && path === '/upload';
    const personal =
      media &&
      ((req.method === 'PATCH' && /^\/[^/]+$/.test(path)) ||
        (req.method === 'POST' && /^\/[^/]+\/request-removal$/.test(path)));
    const organization =
      albums &&
      ((req.method === 'POST' &&
        /^\/(?:folders|organization\/(?:move|memberships)|[^/]+\/items)?$/.test(
          path,
        )) ||
        (req.method === 'PATCH' && /^\/(?:folders\/)?[^/]+$/.test(path)));
    const managementRead =
      !write &&
      (base.endsWith('/takeout') ||
        (media &&
          (/^\/(review|management|storage)(\/|$)/.test(path) ||
            (path === '/' &&
              typeof req.query.view === 'string' &&
              !['library', 'favorites'].includes(req.query.view)) ||
            req.query.review !== undefined ||
            req.query.need !== undefined ||
            req.query.import !== undefined)) ||
        (albums && path === '/origins'));
    const adminOnly =
      managementRead || (write && !intake && !personal && !organization);
    if (adminOnly && member.role !== 'administrator') throw forbidden();
    requestScope.run(
      { ...member, actor, session, write, intake, adminOnly },
      next,
    );
  };
}

export async function lockFamily(
  manager: Pick<EntityManager, 'query'>,
  owner: string,
) {
  await manager.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('photos.family:' || $1::text, 0))",
    [owner],
  );
}

async function setScope(query: QueryRunner['query'], scope: FamilyScope) {
  if (scope.write) await lockFamily({ query }, scope.owner);
  const [member]: Pick<FamilyScope, 'owner' | 'role' | 'epoch'>[] = await query(
    effectiveMember,
    [scope.actor, scope.session],
  );
  if (
    !member ||
    member.owner !== scope.owner ||
    member.role !== scope.role ||
    member.epoch !== scope.epoch
  )
    throw forbidden();
  await query(
    `SELECT set_config('search_path', 'family_scope, public', true),
        set_config('photos.family_owner', $1, true),
        set_config('photos.family_actor', $2, true),
        set_config('photos.family_write', $3, true),
        set_config('photos.family_admin', $4, true),
        set_config('photos.family_intake', $5, true)`,
    [
      scope.owner,
      scope.actor,
      scope.write ? 'on' : 'off',
      scope.role === 'administrator' ? 'on' : 'off',
      scope.intake ? 'on' : 'off',
    ],
  );
}

// Keep PostgreSQL settings transaction-local, including for pinned import
// runners. The request keeps the authenticated person separate from the scope.
export function scopedDatabase(db: DataSource): DataSource {
  function createQueryRunner() {
    const scope = currentFamily();
    if (!scope) return db.createQueryRunner();
    const runner = db.createQueryRunner();
    const query = runner.query.bind(runner);
    const start = runner.startTransaction.bind(runner);
    const commit = runner.commitTransaction.bind(runner);
    const rollback = runner.rollbackTransaction.bind(runner);
    let control = false;
    async function transactionControl<T>(operation: () => Promise<T>) {
      control = true;
      try {
        return await operation();
      } finally {
        control = false;
      }
    }

    runner.startTransaction = async (isolation) => {
      const nested = runner.isTransactionActive;
      await transactionControl(() => start(isolation));
      if (nested) return;
      try {
        await setScope(query, scope);
      } catch (failure) {
        await runner.rollbackTransaction();
        throw failure;
      }
    };
    runner.commitTransaction = () => transactionControl(commit);
    runner.rollbackTransaction = () => transactionControl(rollback);
    runner.query = async (...args: Parameters<QueryRunner['query']>) => {
      if (control || runner.isTransactionActive) return query(...args);
      // Advisory import locks live on the pinned connection and must be
      // released even when the member has just been revoked.
      if (args[0].startsWith('SELECT pg_advisory_unlock('))
        return query(...args);
      await runner.startTransaction();
      try {
        const result = await query(...args);
        await runner.commitTransaction();
        return result;
      } catch (failure) {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        throw failure;
      }
    };
    return runner;
  }
  const scoped = {
    createQueryRunner,
    async query(...args: Parameters<DataSource['query']>) {
      if (!currentFamily()) return db.query(...args);
      const runner = createQueryRunner();
      try {
        return await runner.query(args[0], args[1]);
      } finally {
        await runner.release();
      }
    },
    async transaction(...args: Parameters<DataSource['transaction']>) {
      if (!currentFamily()) return db.transaction(...args);
      const runner = createQueryRunner();
      try {
        return await runner.manager.transaction(...args);
      } finally {
        await runner.release();
      }
    },
  };
  return scoped as DataSource;
}

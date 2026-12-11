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

export function familyContext(
  db: DataSource,
  { forceFamily = false } = {},
): RequestHandler {
  return async (req, res, next) => {
    const requested = req.get('x-photos-library');
    if (!forceFamily && requested === undefined) {
      next();
      return;
    }
    if (!forceFamily && requested !== 'family')
      throw new HttpError(
        400,
        'INVALID_LIBRARY',
        'No se reconoció la biblioteca activa.',
      );
    const actor = currentUser(res.locals).id;
    const [member]: { owner: string; role: FamilyRole; epoch: string }[] =
      await db.query(
        `SELECT membership.library_id AS owner, membership.role, account.authorization_epoch::text AS epoch
        FROM family_members membership JOIN libraries library ON library.id = membership.library_id
        JOIN users account ON account.id = membership.user_id
        WHERE library.personal_owner IS NULL AND membership.user_id = $1 AND membership.accepted AND account.state = 'active' AND NOT account.password_temporary`,
        [actor],
      );
    const write = req.method !== 'GET' && req.method !== 'HEAD';
    const intake =
      req.method === 'POST' &&
      (/\/takeout$/.test(req.baseUrl) ||
        (/\/media$/.test(req.baseUrl) && req.path === '/upload'));
    if (
      !member ||
      (write &&
        member.role !== 'administrator' &&
        !(intake && member.role === 'collaborator'))
    )
      throw forbidden();
    requestScope.run(
      { ...member, actor, write, adminOnly: write && !intake },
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
  const [member]: { role: FamilyRole; epoch: string }[] = await query(
    `SELECT member.role, account.authorization_epoch::text AS epoch FROM public.family_members member JOIN public.users account ON account.id = member.user_id
      WHERE library_id = $1 AND user_id = $2 AND accepted AND account.state = 'active' AND NOT account.password_temporary`,
    [scope.owner, scope.actor],
  );
  if (
    !member ||
    member.role !== scope.role ||
    member.epoch !== scope.epoch ||
    (scope.write && member.role === 'reader') ||
    (scope.adminOnly && member.role !== 'administrator')
  )
    throw forbidden();
  await query(
    `SELECT set_config('search_path', 'family_scope, public', true),
        set_config('photos.family_owner', $1, true),
        set_config('photos.family_actor', $2, true),
        set_config('photos.family_write', $3, true)`,
    [scope.owner, scope.actor, scope.write ? 'on' : 'off'],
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

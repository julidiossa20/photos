import { AsyncLocalStorage } from 'node:async_hooks';
import { allowedApplications, lockFamily } from '@photos/auth';
import type { ApplicationId, FamilyRole } from '@photos/shared';
import type { RequestHandler } from 'express';
import type { DataSource, EntityManager, QueryRunner } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import { currentUser } from '../auth/session-middleware.js';
import {
  applicationAccessMode,
  effectiveContext,
  recordRepresentation,
} from './identity.js';

type FamilyScope = {
  owner: string;
  actor: string;
  authenticated: string;
  locals: Record<string, unknown>;
  contextId: string;
  action: string;
  audited: boolean;
  role: FamilyRole;
  epoch: string;
  intake: boolean;
  write: boolean;
  application: ApplicationId;
  applications: ApplicationId[];
};
type TransactionWork = (manager: EntityManager) => Promise<unknown>;
type Isolation = Parameters<DataSource['transaction']>[0];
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
}

const effectiveRole = (
  member: Awaited<ReturnType<typeof effectiveContext>>,
): FamilyRole =>
  !member.target && member.role === 'administrator' && member.admin
    ? 'administrator'
    : 'reader';

async function resolveScope(
  db: DataSource,
  locals: Record<string, unknown>,
  application: ApplicationId,
  options: { write: boolean; intake: boolean; action: string },
): Promise<FamilyScope> {
  const authenticated = currentUser(locals).id;
  const member = await effectiveContext(db, locals);
  const role = effectiveRole(member);
  const actor = member.target ?? authenticated;
  const applications = await allowedApplications(
    db,
    actor,
    applicationAccessMode(member),
  );
  if (!applications.includes(application))
    throw new HttpError(
      403,
      'APPLICATION_ACCESS_DENIED',
      'Esta aplicación no está disponible para esta cuenta.',
    );
  return {
    owner: member.owner,
    epoch: member.epoch,
    role,
    contextId: member.contextId,
    actor,
    authenticated,
    locals,
    audited: false,
    application,
    applications,
    ...options,
  };
}

/**
 * Runs work outside a routed request with the same family scope as a Photos
 * upload (`intake`) or a Documents change, for resumable upload sessions.
 */
export async function withFamilyScope<T>(
  db: DataSource,
  locals: Record<string, unknown>,
  target: 'media' | 'document',
  work: () => Promise<T>,
): Promise<T> {
  const scope = await resolveScope(
    db,
    locals,
    target === 'media' ? 'photos' : 'documents',
    target === 'media'
      ? {
          write: true,
          intake: true,
          action: 'represented_write POST /media/upload',
        }
      : { write: true, intake: false, action: 'represented_document_change' },
  );
  return requestScope.run(scope, work);
}

export function familyContext(
  db: DataSource,
  application: ApplicationId = 'photos',
): RequestHandler {
  return async (req, res, next) => {
    const write = req.method !== 'GET' && req.method !== 'HEAD';
    const base = req.baseUrl.toLowerCase();
    const path = req.path.toLowerCase().replace(/\/$/, '') || '/';
    const media = base.endsWith('/media');
    const albums = base.endsWith('/albums');
    const documents = base.endsWith('/documents');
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
      application === 'photos' &&
      (managementRead || (write && !intake && !personal && !organization));
    const scope = await resolveScope(db, res.locals, application, {
      write,
      intake,
      action: documents
        ? 'represented_document_change'
        : application === 'home'
          ? 'represented_home_change'
          : `represented_write ${req.method} ${base}${path}`,
    });
    if (adminOnly && scope.role !== 'administrator') throw forbidden();
    requestScope.run(scope, next);
  };
}

export { lockFamily };

async function setScope(query: QueryRunner['query'], scope: FamilyScope) {
  if (scope.write) await lockFamily({ query }, scope.owner);
  const member = await effectiveContext(
    { query } as Pick<DataSource, 'query'>,
    scope.locals,
  );
  if (
    member.owner !== scope.owner ||
    effectiveRole(member) !== scope.role ||
    member.epoch !== scope.epoch ||
    member.contextId !== scope.contextId
  )
    throw forbidden();
  const access = await allowedApplications(
    { query },
    scope.actor,
    applicationAccessMode(member),
  );
  if (!access.includes(scope.application)) throw forbidden();
  scope.applications = access;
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
    async transaction(
      workOrIsolation: TransactionWork | Isolation,
      work?: TransactionWork,
    ) {
      function run(manager: EntityManager, callback: TransactionWork) {
        return typeof workOrIsolation === 'function'
          ? manager.transaction(callback)
          : manager.transaction(workOrIsolation, callback);
      }
      const callback =
        typeof workOrIsolation === 'function' ? workOrIsolation : work;
      if (!callback) throw new Error('Falta la operación de la transacción.');
      const scope = currentFamily();
      if (!scope) return run(db.manager, callback);
      const runner = createQueryRunner();
      try {
        if (
          scope.write &&
          scope.actor !== scope.authenticated &&
          !scope.audited
        ) {
          const result = await run(runner.manager, async (manager) => {
            const value = await callback(manager);
            await recordRepresentation(
              manager,
              scope.owner,
              scope.authenticated,
              scope.actor,
              scope.action,
            );
            return value;
          });
          scope.audited = true;
          return result;
        }
        return await run(runner.manager, callback);
      } finally {
        await runner.release();
      }
    },
  };
  return scoped as DataSource;
}

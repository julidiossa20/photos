import { allowedApplications } from '@photos/auth';
import { type RequestHandler, Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import type { Config } from '../../config/env.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput } from '../../middlewares/validation.js';
import type { AuthService } from '../auth/service.js';
import { authenticate, currentUser } from '../auth/session-middleware.js';
import { mediaStreamKey, signedStreamSession } from '../media/stream-links.js';
import type { StorageSettings } from '../storage/volume.js';
import { registerFamilyAccounts } from './accountsRoutes.js';
import { registerFamilyContributions } from './contributionRoutes.js';
import {
  applicationAccessMode,
  contextChanged,
  effectiveContext,
  recordRepresentation,
  sessionContext,
} from './identity.js';
import { registerFamilyRemovals } from './removalRoutes.js';
import { denied, empty, familyOwner, unavailable } from './routeSupport.js';
import { lockFamily } from './scope.js';
export function familyRoutes(
  db: DataSource,
  auth: AuthService,
  config: Config,
  storage?: StorageSettings,
) {
  const router = Router();
  const protect = csrf(config);
  const streamKey = mediaStreamKey(config);
  const session = authenticate(auth);
  const signedSession = signedStreamSession(streamKey, auth);
  // Signed video links stand in for the session credential; every later
  // membership and preview check still applies.
  const identify: RequestHandler = (req, res, next) =>
    req.method === 'GET' && /\/preview\/video\/stream$/.test(req.path)
      ? signedSession(req, res, next)
      : session(req, res, next);
  router.use(secureTransport(config), identify, (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (
      req.method !== 'GET' &&
      req.method !== 'HEAD' &&
      !req.get('authorization')
    )
      protect(req, res, next);
    else next();
  });
  router.get('/', async (req, res) => {
    parseInput(empty, req.query);
    let member = await sessionContext(db, res.locals);
    if (member?.target && !member.represented) {
      member = await db.transaction(async (manager) => {
        const owner = await familyOwner(manager);
        await lockFamily(manager, owner);
        const current = await sessionContext(manager, res.locals);
        if (!current?.target || current.represented) return current;
        await manager.query(
          'UPDATE public.sessions SET family_effective_user=NULL, family_context_id=gen_random_uuid(), family_admin_mode=false WHERE id=$1',
          [res.locals.sessionId],
        );
        await recordRepresentation(
          manager,
          owner,
          currentUser(res.locals).id,
          current.target,
          'representation_ended',
        );
        return sessionContext(manager, res.locals);
      });
    }
    if (!member) throw denied();
    res.json({
      role: member.target ? 'reader' : member.role,
      admin: !member.target && member.role === 'administrator' && member.admin,
      canSwitch: member.role === 'administrator',
      epoch: member.epoch,
      contextId: member.contextId,
      represented: member.represented,
      applications: await allowedApplications(
        db,
        member.target ?? currentUser(res.locals).id,
        applicationAccessMode(member),
      ),
    });
  });

  router.use(async (req, res, next) => {
    if (
      /^\/(?:my-contributions|my-removals|tree|destinations|contributions|removals|references)(?:\/|$)/.test(
        req.path,
      )
    ) {
      const member = await effectiveContext(db, res.locals);
      const actor = member.target ?? currentUser(res.locals).id;
      if (
        !(
          await allowedApplications(db, actor, applicationAccessMode(member))
        ).includes('photos')
      )
        throw denied();
    }
    next();
  });

  router.get('/mode/accounts', async (req, res) => {
    const { q } = parseInput(
      z.strictObject({ q: z.string().trim().max(120).default('') }),
      req.query,
    );
    const member = await effectiveContext(db, res.locals);
    if (member.role !== 'administrator') throw denied();
    res.json(
      await db.query(
        `SELECT account.id, account.name, account.email
       FROM public.family_members member JOIN public.users account ON account.id=member.user_id
       WHERE member.library_id=$1 AND member.accepted AND account.state='active' AND NOT account.password_temporary
         AND account.id<>$2 AND strpos(lower(account.name || ' ' || account.email), lower($3))>0
       ORDER BY account.name, account.id LIMIT 40`,
        [member.owner, currentUser(res.locals).id, q],
      ),
    );
  });

  router.patch('/mode', async (req, res) => {
    parseInput(empty, req.query);
    const { admin, userId } = parseInput(
      z
        .strictObject({ admin: z.boolean(), userId: z.uuid().optional() })
        .refine(({ admin, userId }) => !admin || !userId),
      req.body,
    );
    const actor = currentUser(res.locals).id;
    await db.transaction(async (manager) => {
      const owner = await familyOwner(manager);
      await lockFamily(manager, owner);
      const member = await sessionContext(manager, res.locals);
      if (member?.role !== 'administrator') throw denied();
      if (
        (member.target || res.locals.familyContextId !== undefined) &&
        res.locals.familyContextId !== member.contextId
      )
        throw contextChanged();
      if (userId) {
        const [target] = await manager.query(
          `SELECT 1 FROM public.family_members member JOIN public.users account ON account.id = member.user_id
           WHERE member.library_id=$1 AND member.user_id=$2 AND member.user_id<>$3
             AND member.accepted AND account.state='active' AND NOT account.password_temporary`,
          [owner, userId, actor],
        );
        if (!target) throw unavailable();
      }
      await manager.query(
        'UPDATE public.sessions SET family_admin_mode=$2, family_effective_user=$3, family_context_id=gen_random_uuid() WHERE id=$1',
        [res.locals.sessionId, admin, userId ?? null],
      );
      if (member.target)
        await recordRepresentation(
          manager,
          owner,
          actor,
          member.target,
          'representation_ended',
        );
      if (userId)
        await recordRepresentation(
          manager,
          owner,
          actor,
          userId,
          'representation_started',
        );
    });
    res.sendStatus(204);
  });
  registerFamilyAccounts(router, db);
  registerFamilyContributions(router, db, storage, streamKey);
  registerFamilyRemovals(router, db, storage, streamKey);
  return router;
}

import { allowedApplications, type ApplicationAccessMode } from '@photos/auth';
import { applicationSchema, type ApplicationAccount } from '@photos/shared';
import { Router } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';

type Context = {
  owner: string;
  actor: string;
  authenticated: string;
  accessMode: ApplicationAccessMode;
  contextId: string;
};
export function ecosystemRoutes(options: {
  db: DataSource;
  context(
    db: Pick<DataSource, 'query'>,
    locals: Record<string, unknown>,
  ): Promise<Context>;
  lock(manager: EntityManager, owner: string): Promise<void>;
  error(status: number, code: string, message: string): Error;
}) {
  const { db, error } = options;
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  function requireAdministrator(context: Context) {
    if (context.accessMode !== 'administrator')
      throw error(
        403,
        'FORBIDDEN',
        'Entra en modo Administrador para gestionar aplicaciones.',
      );
  }
  router.get('/', async (_req, res) => {
    const context = await options.context(db, res.locals);
    const applications = await allowedApplications(
      db,
      context.actor,
      context.accessMode,
    );
    res.json({
      applications,
      canManage: context.accessMode === 'administrator',
    });
  });
  router.get('/accounts', async (_req, res) => {
    const context = await options.context(db, res.locals);
    requireAdministrator(context);
    const users: ApplicationAccount[] = await db.query(
      `SELECT account.id,account.name,account.email,
        COALESCE(array_agg(app.name ORDER BY app.name) FILTER(WHERE COALESCE(access.enabled,app.name='photos' AND member.role<>'administrator')),'{}') AS applications
      FROM public.users account
      JOIN public.family_members member ON member.user_id=account.id
      CROSS JOIN (VALUES ('photos'),('documents'),('home')) app(name)
      LEFT JOIN public.application_access access ON access.user_id=account.id AND access.application=app.name
      WHERE member.library_id=$1 AND member.accepted
      GROUP BY account.id,account.name,account.email
      ORDER BY lower(account.name),account.id LIMIT 500`,
      [context.owner],
    );
    res.json(users);
  });
  router.patch('/accounts/:id', async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const edit = z
      .strictObject({ application: applicationSchema, enabled: z.boolean() })
      .safeParse(req.body);
    if (!id.success || !edit.success)
      throw error(400, 'INVALID_INPUT', 'Revisa la cuenta y la aplicación.');
    const initial = await options.context(db, res.locals);
    requireAdministrator(initial);
    await db.transaction(async (manager) => {
      await options.lock(manager, initial.owner);
      const context = await options.context(manager, res.locals);
      requireAdministrator(context);
      if (context.contextId !== initial.contextId)
        throw error(
          409,
          'FAMILY_CONTEXT_CHANGED',
          'El contexto de la sesión cambió.',
        );
      const [member]: { role: string }[] = await manager.query(
        'SELECT role FROM public.family_members WHERE library_id=$1 AND user_id=$2 AND accepted',
        [context.owner, id.data],
      );
      if (!member)
        throw error(
          404,
          'ACCOUNT_NOT_FOUND',
          'No encontramos esa cuenta familiar.',
        );
      const { application, enabled } = edit.data;
      const profileMode =
        member.role === 'administrator' ? 'profile' : 'member';
      if (
        (await allowedApplications(manager, id.data, profileMode)).includes(
          application,
        ) === enabled
      )
        return;
      await manager.query(
        `INSERT INTO public.application_access(user_id,application,enabled) VALUES($1,$2,$3)
        ON CONFLICT(user_id,application) DO UPDATE SET enabled=excluded.enabled`,
        [id.data, application, enabled],
      );
      await manager.query(
        'UPDATE public.users SET authorization_epoch=authorization_epoch+1 WHERE id=$1',
        [id.data],
      );
      await manager.query(
        'INSERT INTO public.family_admin_history(library_id,actor_id,target_id,action) VALUES($1,$2,$3,$4)',
        [
          context.owner,
          context.authenticated,
          id.data,
          `application_${enabled ? 'granted' : 'revoked'}_${application}`,
        ],
      );
    });
    res.sendStatus(204);
  });
  return router;
}

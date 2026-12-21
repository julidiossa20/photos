import type { ApplicationAccessMode } from '@photos/auth';
import type { FamilyRole } from '@photos/shared';
import type { DataSource } from 'typeorm';
import { HttpError } from '@photos/server-core/errors';
import { currentUser } from '../auth/session-middleware.js';

type SessionContext = {
  owner: string;
  role: FamilyRole;
  admin: boolean;
  epoch: string;
  contextId: string;
  target: string | null;
  targetRole: FamilyRole | null;
  represented: {
    id: string;
    name: string;
    email: string;
    createdAt: string;
  } | null;
};

export function applicationAccessMode(
  context: SessionContext,
): ApplicationAccessMode {
  const role = context.target ? context.targetRole : context.role;
  if (role !== 'administrator') return 'member';
  return !context.target && context.admin ? 'administrator' : 'profile';
}

export async function sessionContext(
  db: Pick<DataSource, 'query'>,
  locals: Record<string, unknown>,
) {
  const [context]: SessionContext[] = await db.query(
    `SELECT membership.library_id AS owner, membership.role, session.family_admin_mode AS admin,
        concat(account.authorization_epoch, ':', target.authorization_epoch) AS epoch,
        COALESCE(session.family_context_id::text, md5('photos.family:' || session.id::text)) AS "contextId",
        session.family_effective_user AS target, represented.role AS "targetRole",
        CASE WHEN represented.accepted AND target.state = 'active' AND NOT target.password_temporary
          AND membership.role = 'administrator' THEN jsonb_build_object(
            'id', target.id, 'name', target.name, 'email', target.email, 'createdAt', target.created_at
          ) END AS represented
     FROM public.sessions session JOIN public.users account ON account.id = session.user_id
     JOIN public.family_members membership ON membership.user_id = account.id AND membership.accepted
     JOIN public.libraries library ON library.id = membership.library_id AND library.personal_owner IS NULL
     LEFT JOIN public.users target ON target.id = session.family_effective_user
     LEFT JOIN public.family_members represented ON represented.user_id = target.id
       AND represented.library_id = membership.library_id
     WHERE session.id = $1 AND account.id = $2 AND session.revoked_at IS NULL
       AND session.expires_at > now() AND account.state = 'active' AND NOT account.password_temporary`,
    [locals.sessionId, currentUser(locals).id],
  );
  return context;
}

export function contextChanged() {
  return new HttpError(
    409,
    'FAMILY_CONTEXT_CHANGED',
    'Cambió el usuario de la biblioteca. Vuelve a abrir la vista.',
  );
}

export async function effectiveContext(
  db: Pick<DataSource, 'query'>,
  locals: Record<string, unknown>,
) {
  const context = await sessionContext(db, locals);
  if (!context)
    throw new HttpError(
      403,
      'FAMILY_ACCESS_DENIED',
      'Tu cuenta no tiene acceso a la biblioteca familiar.',
    );
  if (
    (locals.familyContextId !== undefined &&
      locals.familyContextId !== context.contextId) ||
    (context.target &&
      (!context.represented || locals.familyContextId !== context.contextId))
  )
    throw contextChanged();
  return context;
}

export async function requireOwnSession(
  db: Pick<DataSource, 'query'>,
  locals: Record<string, unknown>,
) {
  const [session] = await db.query(
    "SELECT family_effective_user AS target, COALESCE(family_context_id::text, md5('photos.family:' || id::text)) AS context FROM public.sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at > now()",
    [locals.sessionId, currentUser(locals).id],
  );
  if (
    !session ||
    session.target ||
    (locals.familyContextId !== undefined &&
      locals.familyContextId !== session.context)
  )
    throw new HttpError(
      403,
      'OWN_SESSION_REQUIRED',
      'Vuelve a tu cuenta para gestionar la contraseña o las sesiones.',
    );
}

export async function recordRepresentation(
  db: Pick<DataSource, 'query'>,
  owner: string,
  authenticated: string,
  represented: string,
  action: string,
) {
  await db.query(
    'INSERT INTO public.family_admin_history (library_id, actor_id, target_id, action) VALUES ($1,$2,$3,$4)',
    [owner, authenticated, represented, action],
  );
}

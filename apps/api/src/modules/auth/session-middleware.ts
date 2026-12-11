import type { Role, UserProfile } from '@photos/shared';
import type { RequestHandler } from 'express';
import { HttpError, unauthorized } from '../../common/errors.js';
import type { AuthService, Channel } from './service.js';
import { ACCESS_COOKIE } from './session-transport.js';

export function authenticate(
  service: AuthService,
  allowTemporaryPassword = false,
): RequestHandler {
  return async (req, res, next) => {
    const authorization = req.get('authorization');
    const channel: Channel = authorization === undefined ? 'web' : 'android';
    const token: unknown =
      channel === 'web'
        ? req.cookies[ACCESS_COOKIE]
        : /^Bearer ([A-Za-z0-9._-]+)$/i.exec(authorization ?? '')?.[1];
    if (typeof token !== 'string') throw unauthorized();
    const { user, sessionId } = await service.authenticate(token, channel);
    if (user.passwordTemporary && !allowTemporaryPassword)
      throw new HttpError(
        403,
        'PASSWORD_CHANGE_REQUIRED',
        'Cambia la contraseña temporal en Perfil.',
      );
    res.locals.user = user;
    res.locals.sessionId = sessionId;
    next();
  };
}

export function currentUser(locals: Record<string, unknown>) {
  return locals.user as UserProfile;
}

export function requireRole(role: Role): RequestHandler {
  return (_req, res, next) => {
    if (currentUser(res.locals).role !== role) {
      return next(new HttpError(403, 'FORBIDDEN', 'Acceso denegado.'));
    }
    next();
  };
}

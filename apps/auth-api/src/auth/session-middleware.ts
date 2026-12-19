import type { Role, UserProfile } from '@photos/shared';
import type { RequestHandler } from 'express';
import { HttpError, unauthorized } from '@photos/server-core/errors';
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
    const binding = req.get('X-Photos-Context');
    const query = req.query._context;
    if (query !== undefined) {
      if (
        (req.method !== 'GET' && req.method !== 'HEAD') ||
        typeof query !== 'string' ||
        (binding !== undefined && binding !== query)
      )
        throw new HttpError(
          400,
          'INVALID_FAMILY_CONTEXT',
          'El contexto de la solicitud no es válido.',
        );
      const { _context, ...parameters } = req.query;
      Object.defineProperty(req, 'query', {
        value: parameters,
        configurable: true,
      });
    }
    res.locals.familyContextId = binding ?? query;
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

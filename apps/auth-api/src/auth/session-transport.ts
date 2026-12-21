import { API_PREFIX } from '@photos/shared';
import type { CookieOptions, Request, Response } from 'express';
import type { Config } from '@photos/server-core/env';
import type { AuthService, Channel } from './service.js';

export const ACCESS_COOKIE = 'photos_access';
const REFRESH_COOKIE = 'photos_refresh';

export function sessionTransport(channel: Channel, config: Config) {
  function cookies(req: Request): CookieOptions {
    return {
      httpOnly: true,
      secure: config.NODE_ENV === 'production' || req.secure,
      sameSite: 'strict',
    };
  }

  function reply(
    req: Request,
    res: Response,
    result: Awaited<ReturnType<AuthService['login']>>,
  ) {
    if (channel === 'android') {
      res.json({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
      });
      return;
    }
    res.cookie(ACCESS_COOKIE, result.accessToken, {
      ...cookies(req),
      path: API_PREFIX,
      maxAge: Math.min(
        config.ACCESS_TTL_SECONDS * 1000,
        Math.max(0, +result.expiresAt - Date.now()),
      ),
    });
    res.cookie(REFRESH_COOKIE, result.refreshToken, {
      ...cookies(req),
      path: `${API_PREFIX}/auth/web`,
      expires: result.expiresAt,
    });
    res.sendStatus(204);
  }

  function refreshInput(req: Request): unknown {
    return channel === 'web'
      ? { refreshToken: req.cookies[REFRESH_COOKIE] }
      : req.body;
  }

  function clear(req: Request, res: Response) {
    if (channel === 'web') {
      res.clearCookie(ACCESS_COOKIE, { ...cookies(req), path: API_PREFIX });
      res.clearCookie(REFRESH_COOKIE, {
        ...cookies(req),
        path: `${API_PREFIX}/auth/web`,
      });
    }
  }

  return { reply, refreshInput, clear };
}

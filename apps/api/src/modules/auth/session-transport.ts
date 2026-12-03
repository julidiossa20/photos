import type { CookieOptions, Request, Response } from 'express';
import { API_PREFIX } from '@photos/shared';
import type { Config } from '../../config/env.js';
import type { AuthService, Channel } from './service.js';

export const ACCESS_COOKIE = 'photos_access';
const REFRESH_COOKIE = 'photos_refresh';

export function sessionTransport(channel: Channel, config: Config) {
  const cookies: CookieOptions = {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'strict',
  };
  const access = { ...cookies, path: API_PREFIX };
  const refresh = { ...cookies, path: `${API_PREFIX}/auth/web` };

  function reply(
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
      ...access,
      maxAge: Math.min(
        config.ACCESS_TTL_SECONDS * 1000,
        Math.max(0, +result.expiresAt - Date.now()),
      ),
    });
    res.cookie(REFRESH_COOKIE, result.refreshToken, {
      ...refresh,
      expires: result.expiresAt,
    });
    res.sendStatus(204);
  }

  function refreshInput(req: Request): unknown {
    return channel === 'web'
      ? { refreshToken: req.cookies[REFRESH_COOKIE] }
      : req.body;
  }

  function clear(res: Response) {
    if (channel === 'web') {
      res.clearCookie(ACCESS_COOKIE, access);
      res.clearCookie(REFRESH_COOKIE, refresh);
    }
  }

  return { reply, refreshInput, clear };
}

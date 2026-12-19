import { loginSchema, refreshSchema, registerSchema } from '@photos/shared';
import type { Request, Response } from 'express';
import { unauthorized } from '@photos/server-core/errors';
import type { Config } from '@photos/server-core/env';
import { parseInput, validateRoute } from '@photos/server-core/validation';
import type { AuthService, Channel } from './service.js';
import { sessionTransport } from './session-transport.js';

export function authController(
  service: AuthService,
  channel: Channel,
  config: Config,
) {
  const transport = sessionTransport(channel, config);
  return {
    async register(req: Request, res: Response) {
      validateRoute(req);
      await service.register(parseInput(registerSchema, req.body));
      res.sendStatus(204);
    },
    async login(req: Request, res: Response) {
      validateRoute(req);
      transport.reply(
        req,
        res,
        await service.login(parseInput(loginSchema, req.body), channel),
      );
    },
    async refresh(req: Request, res: Response) {
      validateRoute(req);
      const parsed = refreshSchema.safeParse(transport.refreshInput(req));
      if (!parsed.success) throw unauthorized();
      transport.reply(
        req,
        res,
        await service.refresh(parsed.data.refreshToken, channel),
      );
    },
    async logout(req: Request, res: Response) {
      validateRoute(req);
      const body = transport.refreshInput(req);
      const parsed = refreshSchema.safeParse(body);
      if (parsed.success)
        await service.logout(parsed.data.refreshToken, channel);
      else if (channel === 'android') parseInput(refreshSchema, body);
      transport.clear(req, res);
      res.sendStatus(204);
    },
  };
}

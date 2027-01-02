import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import {
  API_PREFIX,
  type MediaStreamLink,
  mediaStreamLinkTtlSeconds,
} from '@photos/shared';
import type { Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { parseInput } from '../../middlewares/validation.js';
import type { AuthService } from '../auth/service.js';
import { currentUser } from '../auth/session-middleware.js';

const claims = z.strictObject({
  u: z.uuid(),
  s: z.uuid(),
  c: z.enum(['web', 'android']),
  x: z.string().max(200).optional(),
  e: z.number().int().positive(),
});
type StreamClaims = z.infer<typeof claims>;
const streamQuery = z.strictObject({ token: z.string().min(1).max(1024) });
const clockSkewSeconds = 60;

/** Dedicated HMAC key derived from the JWT secret; no extra setting needed. */
export function mediaStreamKey(config: Pick<Config, 'JWT_SECRET'>) {
  return Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(config.JWT_SECRET, 'base64url'),
      'photos-media-stream',
      'photos media stream link v1',
      32,
    ),
  );
}

// The stream path (relative to the API prefix) names the route, the resource
// and the variant, so a token only opens the resource it was issued for.
function signature(key: Buffer, path: string, body: string) {
  return createHmac('sha256', key)
    .update(['v1', path, body].join('\n'))
    .digest();
}

export function signStreamToken(
  key: Buffer,
  path: string,
  identity: Omit<StreamClaims, 'e'>,
  now = Date.now(),
) {
  const e = Math.floor(now / 1000) + mediaStreamLinkTtlSeconds;
  const body = Buffer.from(JSON.stringify({ ...identity, e })).toString(
    'base64url',
  );
  const mac = signature(key, path, body).toString('base64url');
  return { token: `${body}.${mac}`, expiresAt: new Date(e * 1000) };
}

export function verifyStreamToken(
  key: Buffer,
  path: string,
  token: string,
  now = Date.now(),
): StreamClaims | null {
  const [, body, mac] =
    /^([A-Za-z0-9_-]{1,900})\.([A-Za-z0-9_-]{43})$/.exec(token) ?? [];
  if (!body || !mac) return null;
  const expected = signature(key, path, body);
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null;
  let parsed: ReturnType<typeof claims.safeParse>;
  try {
    parsed = claims.safeParse(
      JSON.parse(Buffer.from(body, 'base64url').toString('utf8')),
    );
  } catch {
    return null;
  }
  if (!parsed.success) return null;
  const seconds = now / 1000;
  const { e } = parsed.data;
  if (
    e <= seconds ||
    e > seconds + mediaStreamLinkTtlSeconds + clockSkewSeconds
  )
    return null;
  return parsed.data;
}

function routePath(req: Request) {
  const base = req.baseUrl.startsWith(API_PREFIX)
    ? req.baseUrl.slice(API_PREFIX.length)
    : req.baseUrl;
  return base + req.path;
}

/**
 * Answers `<resource>/video/link` with a signed `<resource>/video/stream`
 * path. Call only after the caller has authorized access to the resource.
 */
export function issueStreamLink(
  key: Buffer,
  req: Request,
  res: Response,
): MediaStreamLink {
  const path = routePath(req).replace(/\/link$/, '/stream');
  const context = res.locals.familyContextId;
  const { token, expiresAt } = signStreamToken(key, path, {
    u: currentUser(res.locals).id,
    s: String(res.locals.sessionId),
    c: req.get('authorization') === undefined ? 'web' : 'android',
    ...(typeof context === 'string' ? { x: context } : {}),
  });
  return { path: `${path}?token=${token}`, expiresAt: expiresAt.toISOString() };
}

const invalidLink = () =>
  new HttpError(
    401,
    'MEDIA_LINK_INVALID',
    'El enlace del vídeo ha caducado. Vuelve a abrirlo.',
  );

/**
 * Replaces `authenticate` for signed links: the media element cannot send the
 * Bearer header, so the token carries the session, which is revalidated on
 * every request. The route must still authorize the resource itself.
 */
export function signedStreamSession(
  key: Buffer,
  auth: AuthService,
): RequestHandler {
  return async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    const { token } = parseInput(streamQuery, req.query);
    const identity = verifyStreamToken(key, routePath(req), token);
    if (!identity) throw invalidLink();
    const { user, sessionId } = await auth.resumeSession(
      identity.u,
      identity.s,
      identity.c,
    );
    if (user.passwordTemporary) throw invalidLink();
    res.locals.user = user;
    res.locals.sessionId = sessionId;
    res.locals.familyContextId = identity.x;
    // The Android WebView plays from https://localhost, another origin.
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  };
}

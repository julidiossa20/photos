import {
  androidBuilderHeartbeatSchema,
  androidBuilderPairSchema,
  androidBuildFailureSchema,
  androidBuildLogMaxBytes,
  androidBuildProgressSchema,
  androidIdentityExportSchema,
  androidIdentityUpdateSchema,
} from '@photos/shared';
import express, { type RequestHandler, Router } from 'express';
import { z } from 'zod';
import { HttpError, unauthorized } from '../../../common/errors.js';
import type { Config } from '../../../config/env.js';
import { createRateLimiter } from '../../../middlewares/rate-limit.js';
import { csrf, secureTransport } from '../../../middlewares/security.js';
import { parseInput } from '../../../middlewares/validation.js';
import type { AuthService } from '../../auth/service.js';
import {
  authenticate,
  currentUser,
  requireRole,
} from '../../auth/session-middleware.js';
import type { AndroidReleases } from '../releases.js';
import { withReleaseForm } from '../routes.js';
import type { BuilderService } from './service.js';
import type { RunnerRecord } from './store.js';

const jobParams = z.strictObject({ id: z.uuid() });
const runnerOf = (locals: Record<string, unknown>) =>
  locals.builderRunner as RunnerRecord;

/**
 * Build computer. Administrators pair the helper, queue jobs and follow them
 * (session + CSRF). The helper authenticates with its own bearer token, valid
 * only on `/runner/*`; user sessions are never accepted there.
 */
export function androidBuilderRoutes(
  auth: AuthService,
  config: Config,
  service: BuilderService,
  releases: AndroidReleases | undefined,
) {
  const router = Router();
  router.use(secureTransport(config));
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (!releases)
      throw new HttpError(
        503,
        'ANDROID_RELEASES_NOT_CONFIGURED',
        'La distribución de Android no está activada en este servidor.',
      );
    next();
  });
  if (!releases) return router;

  const protectWeb = csrf(config);
  const administrator: RequestHandler[] = [
    authenticate(auth),
    (req, res, next) => {
      if (req.method !== 'GET' && !req.get('authorization'))
        return protectWeb(req, res, next);
      next();
    },
    requireRole('ADMIN'),
  ];
  const runner: RequestHandler = async (req, res, next) => {
    const token = /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1];
    const found = await service.authenticateRunner(token);
    if (!found) throw unauthorized();
    res.locals.builderRunner = found;
    next();
  };
  // Guessing needs ~2^40 tries per 10-minute code; limit per address and overall.
  const pairLimits = [
    createRateLimiter({ windowMs: 15 * 60_000, limit: 10 }),
    createRateLimiter({
      windowMs: 15 * 60_000,
      limit: 60,
      keyGenerator: () => 'android-builder-pair',
    }),
  ];

  router.get('/', ...administrator, async (_req, res) => {
    res.json(await service.status());
  });
  router.post('/pairing', ...administrator, async (_req, res) => {
    res
      .status(201)
      .json(await service.createPairing(currentUser(res.locals).id));
  });
  router.post('/jobs', ...administrator, async (_req, res) => {
    res.status(201).json(await service.createJob(currentUser(res.locals).id));
  });
  router.post('/jobs/:id/cancel', ...administrator, async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    res.json(await service.cancelJob(id));
  });
  router.get('/jobs/:id/log', ...administrator, async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    res.type('text/plain; charset=utf-8').send(await service.jobLog(id));
  });
  router.patch('/identity', ...administrator, async (req, res) => {
    const input = parseInput(androidIdentityUpdateSchema, req.body);
    res.json(await service.updateIdentity(input));
  });
  router.get('/identity/export', ...administrator, async (_req, res) => {
    res
      .attachment('photos-android-identity.json')
      .json(await service.exportIdentity());
  });
  router.post('/identity/import', ...administrator, async (req, res) => {
    const input = parseInput(androidIdentityExportSchema, req.body);
    res.json(await service.importIdentity(input));
  });
  router.delete('/runner', ...administrator, async (_req, res) => {
    res.json({ revoked: await service.revokeRunner() });
  });

  router.post('/runner/pair', ...pairLimits, async (req, res) => {
    const input = parseInput(androidBuilderPairSchema, req.body);
    res.status(201).json(await service.pair(input));
  });
  router.get('/runner/me', runner, async (_req, res) => {
    res.json(await service.runnerState(runnerOf(res.locals)));
  });
  router.delete('/runner/me', runner, async (_req, res) => {
    res.json({ revoked: await service.unpairSelf(runnerOf(res.locals)) });
  });
  router.post('/runner/heartbeat', runner, async (req, res) => {
    const input = parseInput(androidBuilderHeartbeatSchema, req.body);
    res.json(await service.heartbeat(runnerOf(res.locals), input));
  });
  router.get('/runner/jobs/:id/build-config', runner, async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    res.json(await service.buildConfig(runnerOf(res.locals), id));
  });
  router.put(
    '/runner/jobs/:id/log',
    runner,
    express.text({ type: 'text/plain', limit: androidBuildLogMaxBytes * 2 }),
    async (req, res) => {
      const { id } = parseInput(jobParams, req.params);
      if (typeof req.body !== 'string')
        throw new HttpError(
          415,
          'INVALID_CONTENT_TYPE',
          'Envía el registro como text/plain.',
        );
      await service.saveLog(runnerOf(res.locals), id, req.body);
      res.status(204).end();
    },
  );
  router.post('/runner/jobs/:id/progress', runner, async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    const input = parseInput(androidBuildProgressSchema, req.body);
    res.json(await service.progress(runnerOf(res.locals), id, input));
  });
  router.post('/runner/jobs/:id/fail', runner, async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    const input = parseInput(androidBuildFailureSchema, req.body);
    res.json(await service.failJob(runnerOf(res.locals), id, input));
  });
  router.post('/runner/jobs/:id/result', runner, async (req, res) => {
    const { id } = parseInput(jobParams, req.params);
    const current = runnerOf(res.locals);
    await service.ownedJob(current, id);
    await releases.cleanup().catch(() => undefined);
    await withReleaseForm(req, releases, async (form) => {
      const result = await service.complete(
        current,
        id,
        form.declared.gitRevision,
        (expected) =>
          releases.publish(form.apk, form.declared, true, 'builder', expected),
      );
      res.status(201).json(result);
    });
  });

  return router;
}

import type { Request, Response, Router } from 'express';
import { parseInput } from '../../middlewares/validation.js';
import { sendDerivative } from '../media/delivery.js';
import { issueStreamLink } from '../media/stream-links.js';
import type { StorageSettings } from '../storage/volume.js';
import {
  derivativeKind,
  derivativeQuery,
  empty,
  unavailable,
} from './routeSupport.js';

/** Authorizes the request and names the library item behind a preview. */
export type PreviewSource = (
  req: Request,
  res: Response,
) => Promise<{ owner: string; photo: string }>;

/**
 * Registers a family preview plus its signed video link; `/video/stream` is
 * reached with the link token instead of the session credential.
 */
export function registerPreview(
  router: Router,
  path: string,
  storage: StorageSettings | undefined,
  streamKey: Buffer,
  source: PreviewSource,
) {
  router.get(path, async (req, res) => {
    const kind = derivativeKind(parseInput(derivativeQuery, req.query));
    if (!storage) throw unavailable();
    const { owner, photo } = await source(req, res);
    await sendDerivative(req, res, storage, owner, photo, kind, unavailable);
  });
  router.get(`${path}/video/link`, async (req, res) => {
    parseInput(empty, req.query);
    if (!storage) throw unavailable();
    await source(req, res);
    res.json(issueStreamLink(streamKey, req, res));
  });
  router.get(`${path}/video/stream`, async (req, res) => {
    if (!storage) throw unavailable();
    const { owner, photo } = await source(req, res);
    await sendDerivative(req, res, storage, owner, photo, 'video', unavailable);
  });
}

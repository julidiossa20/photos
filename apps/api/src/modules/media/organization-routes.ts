import {
  mediaTagInputSchema,
  metadataBatchSchema,
  metadataReviewSchema,
  tagRemovalSchema,
} from '@photos/shared';
import type { Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { createRateLimiter } from '../../middlewares/rate-limit.js';
import { parseInput } from '../../middlewares/validation.js';
import { currentUser } from '../auth/session-middleware.js';
import { libraryOwner, requireFamilyAdministrator } from '../family/scope.js';
import type { StorageSettings } from '../storage/volume.js';
import {
  applyMetadataBatch,
  readMediaOrganization,
  reviewMetadata,
} from './metadata-batch.js';
import { deleteTag, listTags, previewTagRemoval, saveTag } from './tags.js';

const params = z.strictObject({ id: z.uuid() });
const empty = z.strictObject({});
const tagQuery = z.strictObject({
  q: z.string().trim().max(80).default(''),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

export const mediaRequestLimit = (limit: number) =>
  createRateLimiter({
    windowMs: 60_000,
    limit,
    keyGenerator: (_req, res) => currentUser(res.locals).id,
  });

export function mountMediaOrganization(
  router: Router,
  db: DataSource,
  storage: StorageSettings,
) {
  const tagListing = mediaRequestLimit(60);
  const tagWrites = mediaRequestLimit(30);
  const tagRemoval = mediaRequestLimit(10);
  const batchReview = mediaRequestLimit(30);
  const batchWrites = mediaRequestLimit(20);
  router.get('/tags', tagListing, async (req, res) => {
    const { q, offset } = parseInput(tagQuery, req.query);
    res.json(await listTags(db, libraryOwner(res.locals), q, offset));
  });
  router.post('/tags', tagWrites, async (req, res) => {
    const { name } = parseInput(mediaTagInputSchema, req.body);
    res.status(201).json(await saveTag(db, libraryOwner(res.locals), name));
  });
  router.patch('/tags/:id', tagWrites, async (req, res) => {
    const { id } = parseInput(params, req.params);
    const { name } = parseInput(mediaTagInputSchema, req.body);
    res.json(await saveTag(db, libraryOwner(res.locals), name, id));
  });
  router.get('/tags/:id/removal', tagRemoval, async (req, res) => {
    requireFamilyAdministrator();
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    res.json(await previewTagRemoval(db, libraryOwner(res.locals), id));
  });
  router.post('/tags/:id/remove', tagRemoval, async (req, res) => {
    requireFamilyAdministrator();
    const { id } = parseInput(params, req.params);
    const { confirmation } = parseInput(tagRemovalSchema, req.body);
    await deleteTag(db, libraryOwner(res.locals), id, confirmation);
    res.status(204).end();
  });
  router.post('/metadata/review', batchReview, async (req, res) => {
    const { ids } = parseInput(metadataReviewSchema, req.body);
    res.json(await reviewMetadata(db, libraryOwner(res.locals), ids));
  });
  router.post('/metadata/batch', batchWrites, async (req, res) => {
    const batch = parseInput(metadataBatchSchema, req.body);
    res.json(
      await applyMetadataBatch(db, storage, libraryOwner(res.locals), batch),
    );
  });
  router.get('/:id/metadata', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    res.json(await readMediaOrganization(db, libraryOwner(res.locals), id));
  });
}

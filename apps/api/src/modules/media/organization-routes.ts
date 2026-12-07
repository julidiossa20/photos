import {
  mediaTagInputSchema,
  metadataBatchSchema,
  metadataReviewSchema,
} from '@photos/shared';
import type { Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { parseInput } from '../../middlewares/validation.js';
import { currentUser } from '../auth/session-middleware.js';
import type { StorageSettings } from '../storage/volume.js';
import {
  applyMetadataBatch,
  readMediaOrganization,
  reviewMetadata,
} from './metadata-batch.js';
import { deleteTag, listTags, saveTag } from './tags.js';

const params = z.strictObject({ id: z.uuid() });
const empty = z.strictObject({});
const tagQuery = z.strictObject({
  q: z.string().trim().max(80).default(''),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

export function mountMediaOrganization(
  router: Router,
  db: DataSource,
  storage: StorageSettings,
) {
  router.get('/tags', async (req, res) => {
    const { q, offset } = parseInput(tagQuery, req.query);
    res.json(await listTags(db, currentUser(res.locals).id, q, offset));
  });
  router.post('/tags', async (req, res) => {
    const { name } = parseInput(mediaTagInputSchema, req.body);
    res.status(201).json(await saveTag(db, currentUser(res.locals).id, name));
  });
  router.patch('/tags/:id', async (req, res) => {
    const { id } = parseInput(params, req.params);
    const { name } = parseInput(mediaTagInputSchema, req.body);
    res.json(await saveTag(db, currentUser(res.locals).id, name, id));
  });
  router.post('/tags/:id/remove', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.body);
    await deleteTag(db, currentUser(res.locals).id, id);
    res.status(204).end();
  });
  router.post('/metadata/review', async (req, res) => {
    const { ids } = parseInput(metadataReviewSchema, req.body);
    res.json(await reviewMetadata(db, currentUser(res.locals).id, ids));
  });
  router.post('/metadata/batch', async (req, res) => {
    const batch = parseInput(metadataBatchSchema, req.body);
    res.json(
      await applyMetadataBatch(db, storage, currentUser(res.locals).id, batch),
    );
  });
  router.get('/:id/metadata', async (req, res) => {
    const { id } = parseInput(params, req.params);
    parseInput(empty, req.query);
    res.json(await readMediaOrganization(db, currentUser(res.locals).id, id));
  });
}

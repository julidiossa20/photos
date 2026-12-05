import {
  addToAlbumsSchema,
  folderInputSchema,
  folderUpdateSchema,
  organizationMoveSchema,
  organizationQuerySchema,
} from '@photos/shared';
import type { Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { parseInput } from '../../middlewares/validation.js';
import { currentUser } from '../auth/session-middleware.js';
import { addAlbumItems } from './membership.js';
import {
  createFolder,
  editFolder,
  moveOrganization,
  removeFolder,
} from './organization-mutations.js';
import { listOrganization } from './organization-query.js';

const params = z.strictObject({ id: z.uuid() });
const empty = z.strictObject({});

export function mountOrganizationRoutes(router: Router, db: DataSource) {
  router.get('/organization', async (req, res) => {
    res.json(
      await listOrganization(
        db,
        currentUser(res.locals).id,
        parseInput(organizationQuerySchema, req.query),
      ),
    );
  });
  router.post('/folders', async (req, res) => {
    parseInput(empty, req.query);
    const id = await createFolder(
      db,
      currentUser(res.locals).id,
      parseInput(folderInputSchema, req.body),
    );
    res.status(201).json({ id });
  });
  router.patch('/folders/:id', async (req, res) => {
    parseInput(empty, req.query);
    const { id } = parseInput(params, req.params);
    await editFolder(
      db,
      currentUser(res.locals).id,
      id,
      parseInput(folderUpdateSchema, req.body),
    );
    res.status(204).end();
  });
  router.post('/folders/:id/remove', async (req, res) => {
    parseInput(empty, req.query);
    const { id } = parseInput(params, req.params);
    const { folderId } = parseInput(
      z.strictObject({
        confirm: z.literal(id),
        folderId: z.uuid().nullable().optional(),
      }),
      req.body,
    );
    await removeFolder(db, currentUser(res.locals).id, id, folderId);
    res.status(204).end();
  });
  router.post('/organization/move', async (req, res) => {
    parseInput(empty, req.query);
    await moveOrganization(
      db,
      currentUser(res.locals).id,
      parseInput(organizationMoveSchema, req.body),
    );
    res.status(204).end();
  });
  router.post('/organization/memberships', async (req, res) => {
    parseInput(empty, req.query);
    const { albumIds, mediaIds } = parseInput(addToAlbumsSchema, req.body);
    const owner = currentUser(res.locals).id;
    await db.transaction((manager) =>
      addAlbumItems(manager, owner, albumIds, mediaIds),
    );
    res.status(204).end();
  });
}

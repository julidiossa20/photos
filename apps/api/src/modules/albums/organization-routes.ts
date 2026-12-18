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
import { libraryOwner, requireFamilyAdministrator } from '../family/scope.js';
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
        libraryOwner(res.locals),
        parseInput(organizationQuerySchema, req.query),
      ),
    );
  });
  router.post('/folders', async (req, res) => {
    parseInput(empty, req.query);
    const id = await createFolder(
      db,
      libraryOwner(res.locals),
      parseInput(folderInputSchema, req.body),
    );
    res.status(201).json({ id });
  });
  router.patch('/folders/:id', async (req, res) => {
    parseInput(empty, req.query);
    const { id } = parseInput(params, req.params);
    await editFolder(
      db,
      libraryOwner(res.locals),
      id,
      parseInput(folderUpdateSchema, req.body),
    );
    res.status(204).end();
  });
  router.post('/folders/:id/remove', async (req, res) => {
    requireFamilyAdministrator();
    parseInput(empty, req.query);
    const { id } = parseInput(params, req.params);
    const { folderId } = parseInput(
      z.strictObject({
        confirm: z.literal(id),
        folderId: z.uuid().nullable().optional(),
      }),
      req.body,
    );
    await removeFolder(db, libraryOwner(res.locals), id, folderId);
    res.status(204).end();
  });
  router.post('/organization/move', async (req, res) => {
    parseInput(empty, req.query);
    await moveOrganization(
      db,
      libraryOwner(res.locals),
      parseInput(organizationMoveSchema, req.body),
    );
    res.status(204).end();
  });
  router.post('/organization/memberships', async (req, res) => {
    parseInput(empty, req.query);
    const { albumIds, mediaIds } = parseInput(addToAlbumsSchema, req.body);
    const owner = libraryOwner(res.locals);
    await db.transaction((manager) =>
      addAlbumItems(manager, owner, albumIds, mediaIds),
    );
    res.status(204).end();
  });
}

import type { Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { parseInput } from '../../middlewares/validation.js';
import { currentUser } from '../auth/session-middleware.js';
import { sendDerivative } from '../media/delivery.js';
import type { StorageSettings } from '../storage/volume.js';
import { requireRoot } from './permissions.js';

import {
  distinctResourceIds as ids,
  derivativeQuery,
  derivativeKind,
  ownPreviewContext,
  key,
  unavailable,
  familyOwner,
  adminTransaction,
  removalReferences,
  audit,
} from './routeSupport.js';
export function registerFamilyRemovals(
  router: Router,
  db: DataSource,
  storage?: StorageSettings,
) {
  router.get('/my-removals', async (_req, res) => {
    res.json(
      await db.transaction(async (manager) => {
        const owner = await familyOwner(manager);
        const actor = await ownPreviewContext(manager, owner, res.locals);
        return manager.query(
          `SELECT request.id,request.title,request.state,request.requested_at AS "requestedAt",
          request.decided_at AS "decidedAt",request.hidden,item.metadata->>'kind' AS kind
        FROM family_removals request LEFT JOIN media item ON (item.owner_id,item.id) = (request.owner_id,request.media_id)
        WHERE request.owner_id = $1 AND request.user_id = $2 ORDER BY request.requested_at DESC,request.id LIMIT 100`,
          [owner, actor],
        );
      }),
    );
  });

  router.get('/removals', async (_req, res) => {
    res.json(
      await adminTransaction(db, res.locals, (manager, owner) =>
        manager.query(
          `SELECT removal.id,removal.title,removal.requested_at AS "requestedAt",account.name AS requester,removal.hidden,
          item.metadata->>'kind' AS kind,COALESCE(cardinality(removal.references_at_request),0) AS "referenceCount"
        FROM family_removals removal LEFT JOIN users account ON account.id = removal.user_id
        LEFT JOIN media item ON (item.owner_id,item.id) = (removal.owner_id,removal.media_id)
        WHERE removal.owner_id = $1 AND removal.state = 'pending' ORDER BY removal.requested_at,removal.id LIMIT 100`,
          [owner],
        ),
      ),
    );
  });

  router.get('/removals/:id/preview', async (req, res) => {
    const { id } = parseInput(key, req.params);
    const kind = derivativeKind(parseInput(derivativeQuery, req.query));
    if (!storage) throw unavailable();
    const { owner, photo } = await adminTransaction(
      db,
      res.locals,
      async (manager, owner) => {
        const [row] = await manager.query(
          "SELECT media_id FROM family_removals WHERE owner_id = $1 AND id = $2 AND state = 'pending'",
          [owner, id],
        );
        if (!row) throw unavailable();
        return { owner, photo: row.media_id as string };
      },
    );
    await sendDerivative(req, res, storage, owner, photo, kind, unavailable);
  });

  router.get('/removals/:id/references', async (req, res) => {
    const { id } = parseInput(key, req.params);
    res.json(
      await adminTransaction(db, res.locals, async (manager, owner) => {
        const [request] = await manager.query(
          "SELECT media_id FROM family_removals WHERE owner_id = $1 AND id = $2 AND state = 'pending'",
          [owner, id],
        );
        if (!request) throw unavailable();
        return removalReferences(manager, owner, request.media_id);
      }),
    );
  });

  router.post('/removals/:id', async (req, res) => {
    const { id } = parseInput(key, req.params);
    const data = parseInput(
      z.strictObject({
        action: z.enum(['reject', 'resolve', 'trash']),
        folders: ids.default([]),
        albums: ids.default([]),
        rehome: ids.default([]),
        keepHidden: z.boolean().default(false),
        confirm: z.literal(true),
      }),
      req.body,
    );
    const actor = currentUser(res.locals).id;
    await adminTransaction(db, res.locals, async (manager, owner) => {
      const [request] = await manager.query(
        "SELECT media_id FROM family_removals WHERE owner_id = $1 AND id = $2 AND state = 'pending' FOR UPDATE",
        [owner, id],
      );
      if (!request) throw unavailable();
      const photo: string = request.media_id;
      const refs = await removalReferences(manager, owner, photo);
      const folders = data.folders;
      const albums = data.albums;
      if (
        data.action === 'trash' &&
        (folders.length !== refs.folders.length ||
          albums.length !== refs.albums.length)
      )
        throw new HttpError(
          409,
          'FAMILY_REFERENCES_CHANGED',
          'Las referencias cambiaron. Abre otra vez la solicitud antes de enviarla a Papelera.',
        );
      if (data.action !== 'reject') {
        if (
          folders.some(
            (id) => !refs.folders.some((folder) => folder.id === id),
          ) ||
          albums.some((id) => !refs.albums.some((album) => album.id === id))
        )
          throw unavailable();
        await manager.query(
          'UPDATE albums SET cover_id = NULL WHERE owner_id = $1 AND cover_id = $2 AND id = ANY($3::uuid[])',
          [owner, photo, albums],
        );
        await manager.query(
          'DELETE FROM album_media WHERE owner_id = $1 AND media_id = $2 AND album_id = ANY($3::uuid[])',
          [owner, photo, albums],
        );
        await manager.query(
          'DELETE FROM family_folder_media WHERE owner_id = $1 AND media_id = $2 AND folder_id = ANY($3::uuid[])',
          [owner, photo, folders],
        );
        if (data.action === 'trash') {
          await manager.query(
            'UPDATE media SET trashed_at = COALESCE(trashed_at,now()) WHERE owner_id = $1 AND id = $2',
            [owner, photo],
          );
        } else {
          for (const folder of data.rehome)
            await requireRoot(manager, owner, folder, 'photos');
          await manager.query(
            'INSERT INTO family_folder_media(owner_id,folder_id,media_id) SELECT $1,unnest($3::uuid[]),$2 ON CONFLICT DO NOTHING',
            [owner, photo, data.rehome],
          );
        }
      }
      const rejected = data.action === 'reject';
      await manager.query(
        `UPDATE family_removals SET state = $3,hidden = $4,decided_at = now(),decided_by = $5,
          removed_folders = $6,removed_albums = $7 WHERE owner_id = $1 AND id = $2`,
        [
          owner,
          id,
          rejected ? 'rejected' : 'resolved',
          !rejected && data.keepHidden,
          actor,
          rejected ? [] : folders,
          rejected ? [] : albums,
        ],
      );
      await audit(
        manager,
        owner,
        actor,
        id,
        rejected ? 'removal_rejected' : 'removal_resolved',
      );
    });
    res.sendStatus(204);
  });
}

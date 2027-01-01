import type { DocumentItem } from '@photos/shared';
import type { Router } from 'express';
import type { EntityManager } from 'typeorm';
import { z } from 'zod';

import { catalog, fields } from './catalog.js';
import { annexKind, annexLabel, description, name, uuid } from './schemas.js';
import type { DocumentServices } from './service.js';
import type { DocumentsDependencies } from './types.js';
import { archiveName, zipWriter } from './zip.js';

export const maxAnnexes = 100;
const annexOrder = 'item.annex_position NULLS LAST,item.created_at,item.id';
const editAnnex = z
  .strictObject({
    name: name.optional(),
    description: description.optional(),
    annexKind: annexKind.optional(),
    annexLabel: annexLabel.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0);

export function registerAnnexes(
  router: Router,
  services: DocumentServices,
  dependencies: DocumentsDependencies,
) {
  const {
    db,
    scope,
    error,
    parse,
    document,
    missing,
    denied,
    record,
    canReadBytes,
  } = services;

  /** Annexes of a visible main document; the view hides unauthorized rows. */
  function list(manager: Pick<EntityManager, 'query'>, parent: string) {
    return manager.query(
      `SELECT ${fields}, NULL AS snippet ${catalog}
       WHERE item.annex_of=$1 AND item.trashed_at IS NULL ORDER BY ${annexOrder}`,
      [parent],
    ) as Promise<DocumentItem[]>;
  }

  async function mainDocument(manager: EntityManager, id: string) {
    await manager.query(
      'SELECT id FROM public.documents WHERE id=$1 AND owner_id=$2 FOR UPDATE',
      [id, scope().owner],
    );
    const parent = await document(manager, id);
    if (parent.trashed || parent.state !== 'published' || parent.annexOf)
      throw missing();
    return parent;
  }

  async function annexOf(manager: EntityManager, parent: string, id: string) {
    const annex = await document(manager, id);
    if (annex.annexOf !== parent || annex.trashed) throw missing();
    if (!annex.canOrganize) throw denied();
    return annex;
  }

  router.get('/:id/annexes', async (req, res) => {
    const parent = await document(db, parse(uuid, req.params.id));
    if (parent.trashed || parent.annexOf) throw missing();
    res.json(await list(db, parent.id));
  });

  router.put('/:id/annexes/order', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const { ids } = parse(
      z.strictObject({ ids: z.array(uuid).min(1).max(maxAnnexes) }),
      req.body,
    );
    await db.transaction(async (manager) => {
      const parent = await mainDocument(manager, id);
      if (!parent.canOrganize) throw denied();
      const current: { id: string }[] = await manager.query(
        'SELECT id FROM public.documents WHERE annex_of=$1 AND owner_id=$2 AND trashed_at IS NULL',
        [id, scope().owner],
      );
      const known = new Set(current.map((row) => row.id.toLowerCase()));
      const wanted = ids.map((value) => value.toLowerCase());
      if (
        new Set(wanted).size !== wanted.length ||
        wanted.length !== known.size ||
        wanted.some((value) => !known.has(value))
      )
        throw error(
          409,
          'DOCUMENT_ANNEXES_CHANGED',
          'Los anexos cambiaron. Actualiza el visor.',
        );
      await manager.query(
        `UPDATE public.documents item SET annex_position=ordered.position-1,updated_at=now()
         FROM unnest($1::uuid[]) WITH ORDINALITY AS ordered(id,position)
         WHERE item.id=ordered.id AND item.annex_of=$2`,
        [wanted, id],
      );
      await record(manager, id, 'annex-reordered');
    });
    res.sendStatus(204);
  });

  router.patch('/:id/annexes/:annex', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const target = parse(uuid, req.params.annex);
    const input = parse(editAnnex, req.body);
    await db.transaction(async (manager) => {
      await mainDocument(manager, id);
      const annex = await annexOf(manager, id, target);
      const kind = input.annexKind ?? annex.annexKind ?? 'other';
      const label =
        kind === 'other'
          ? input.annexLabel === undefined
            ? (annex.annexLabel ?? null)
            : input.annexLabel || null
          : null;
      await manager.query(
        `UPDATE public.documents SET name=$2,description=$3,annex_kind=$4,annex_label=$5,updated_at=now()
         WHERE id=$1 AND owner_id=$6`,
        [
          target,
          input.name ?? annex.name,
          input.description ?? annex.description,
          kind,
          label,
          scope().owner,
        ],
      );
      await record(manager, target, 'annex-edited');
    });
    res.sendStatus(204);
  });

  router.post('/:id/annexes/:annex/detach', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const target = parse(uuid, req.params.annex);
    const { mode } = parse(
      z.strictObject({ mode: z.enum(['unlink', 'independent']) }),
      req.body,
    );
    await db.transaction(async (manager) => {
      const parent = await mainDocument(manager, id);
      if (!parent.canOrganize) throw denied();
      await annexOf(manager, id, target);
      // Unlinked files go to the inbox; independent ones stay filed next to the main document.
      await manager.query(
        `UPDATE public.documents SET annex_of=NULL,annex_kind=NULL,annex_label=NULL,annex_position=NULL,
          organization=$2,organized_at=CASE WHEN $2='organized' THEN now() END,
          organized_by=CASE WHEN $2='organized' THEN $3::uuid END,updated_at=now()
         WHERE id=$1 AND owner_id=$4`,
        [
          target,
          mode === 'unlink' ? 'pending' : 'organized',
          scope().actor,
          scope().owner,
        ],
      );
      const action = mode === 'unlink' ? 'annex-unlinked' : 'annex-detached';
      await record(manager, target, action);
      await record(manager, id, action);
    });
    res.sendStatus(204);
  });

  router.get('/:id/bundle.zip', async (req, res) => {
    const parent = await document(db, parse(uuid, req.params.id));
    if (parent.annexOf || !canReadBytes(parent)) throw missing();
    const annexes = (await list(db, parent.id)).filter(canReadBytes);
    const shas: { id: string; sha256: string }[] = annexes.length
      ? await db.query(
          'SELECT id,sha256 FROM public.documents WHERE id=ANY($1::uuid[]) AND owner_id=$2',
          [annexes.map((item) => item.id), scope().owner],
        )
      : [];
    const hashes = new Map(shas.map((row) => [row.id, row.sha256]));
    const total = annexes.reduce((sum, item) => sum + item.size, parent.size);
    if (total > 0xffff_0000)
      throw error(
        413,
        'DOCUMENT_BUNDLE_TOO_LARGE',
        'El documento y sus anexos superan 4 GB. Descárgalos por separado.',
      );
    const used = new Set<string>();
    const files = [
      {
        name: archiveName(used, parent.name, parent.originalName),
        sha256: parent.sha256,
        size: parent.size,
      },
      ...annexes.flatMap((item, index) => {
        const sha256 = hashes.get(item.id);
        return sha256
          ? [
              {
                name: archiveName(
                  used,
                  `${String(index + 1).padStart(2, '0')} - ${item.name}`,
                  item.originalName,
                  'Anexos/',
                ),
                sha256,
                size: item.size,
              },
            ]
          : [];
      }),
    ];
    const first = await dependencies.original(scope().owner, parent.sha256);
    if (first.size !== parent.size) {
      first.stream.destroy();
      throw error(
        503,
        'DOCUMENT_ORIGINAL_MISSING',
        'El original no está disponible.',
      );
    }
    res.attachment(`${archiveName(new Set(), parent.name, '')}.zip`);
    res.type('application/zip');
    const zip = zipWriter(res);
    try {
      for (const [index, file] of files.entries()) {
        const original =
          index === 0
            ? first
            : await dependencies.original(scope().owner, file.sha256);
        await zip.add(file.name, original.stream, file.size);
      }
      await zip.finish();
    } catch {
      // Headers are already sent: abort so the client never keeps a truncated archive.
      first.stream.destroy();
      res.destroy();
    }
  });
}

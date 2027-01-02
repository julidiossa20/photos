import type { Router } from 'express';
import type { EntityManager } from 'typeorm';
import { z } from 'zod';

import { uuid, patch } from './schemas.js';
import type { DocumentServices } from './service.js';
export function registerRecords(
  router: Router,
  {
    db,
    scope,
    error,
    parse,
    requireAdmin,
    folder,
    document,
    record,
    missing,
    denied,
    administrator,
    canReadBytes,
  }: DocumentServices,
) {
  async function update(
    manager: EntityManager,
    id: string,
    input: z.infer<typeof patch>,
  ) {
    const item = await document(manager, id);
    const action = input.action;
    const actor = scope().actor;
    if (input.favorite !== undefined) {
      if (item.state !== 'published' || item.trashed) throw missing();
      await manager.query(
        input.favorite
          ? 'INSERT INTO public.document_favorites(document_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING'
          : 'DELETE FROM public.document_favorites WHERE document_id=$1 AND user_id=$2',
        [id, actor],
      );
      await record(manager, id, input.favorite ? 'favorited' : 'unfavorited');
    }
    if (action === 'request-removal') {
      if (item.state !== 'published' || item.trashed) throw missing();
      await manager.query(
        `INSERT INTO public.document_removals(document_id,user_id) VALUES($1,$2)
        ON CONFLICT(document_id,user_id) DO UPDATE SET state='pending',created_at=now()`,
        [id, actor],
      );
      await record(manager, id, action);
      return;
    }
    if (action === 'approve-removal' || action === 'reject-removal') {
      requireAdmin();
      const [updated] = await manager.query(
        `WITH updated AS (
          UPDATE public.document_removals SET state=$2 WHERE document_id=$1 AND state='pending' RETURNING document_id
        ) SELECT count(*)::integer AS count FROM updated`,
        [id, action === 'approve-removal' ? 'approved' : 'rejected'],
      );
      if (!updated.count)
        throw error(
          409,
          'DOCUMENT_STATE_CHANGED',
          'La solicitud ya se revisó.',
        );
      if (action === 'approve-removal')
        await manager.query(
          'UPDATE public.documents SET trashed_at=now(),updated_at=now() WHERE id=$1',
          [id],
        );
      await record(manager, id, action);
      return;
    }
    if (action === 'retry') {
      if (!item.canOrganize || !canReadBytes(item)) throw denied();
      await manager.query(
        "UPDATE public.document_processing SET status='pending',content='',page_count=NULL,total_pages=NULL,text_status='unknown' WHERE document_id=$1 AND (status='failed' OR (status='ready' AND text_status IN ('partial','unavailable')))",
        [id],
      );
      await record(manager, id, action);
      return;
    }
    const editing =
      input.name !== undefined ||
      input.description !== undefined ||
      input.documentDate !== undefined ||
      input.expiresOn !== undefined ||
      input.tags !== undefined ||
      input.addTags !== undefined ||
      input.folderId !== undefined ||
      input.organization !== undefined;
    if (!action && !editing) return;
    if (
      action === 'approve' ||
      action === 'reject' ||
      action === 'trash' ||
      action === 'restore'
    )
      requireAdmin();
    if (!item.canOrganize || (item.trashed && action !== 'restore'))
      throw denied();
    if (
      item.state !== 'published' &&
      action &&
      ['archive', 'unarchive', 'trash', 'restore'].includes(action)
    )
      throw error(
        409,
        'DOCUMENT_STATE_CHANGED',
        'La aportación debe publicarse primero.',
      );
    if (
      (action === 'approve' || action === 'reject') &&
      item.state !== 'pending'
    )
      throw error(409, 'DOCUMENT_STATE_CHANGED', 'La aportación ya se revisó.');
    if (
      item.annexOf &&
      (action === 'archive' ||
        action === 'unarchive' ||
        (input.organization && input.organization !== 'organized'))
    )
      throw error(
        409,
        'DOCUMENT_ANNEX_LOCKED',
        'Los anexos se archivan y organizan junto con su documento principal.',
      );
    if (input.folderId) {
      if (item.annexOf && input.folderId !== item.folderId)
        throw error(
          409,
          'DOCUMENT_ANNEX_LOCKED',
          'Los anexos se mueven junto con su documento principal.',
        );
      const destination = await folder(manager, input.folderId, true);
      if (
        !administrator() &&
        destination.root !== (await folder(manager, item.folderId)).root
      )
        throw denied();
    }
    const tags = input.tags
      ? [...new Set(input.tags)]
      : input.addTags
        ? [...new Set([...item.tags, ...input.addTags])]
        : item.tags;
    const documentDate =
      input.documentDate === undefined ? item.documentDate : input.documentDate;
    const expiresOn =
      input.expiresOn === undefined
        ? (item.expiresOn ?? null)
        : input.expiresOn;
    // Only edits that touch a date are checked, so older records stay editable.
    if (
      (input.documentDate !== undefined || input.expiresOn !== undefined) &&
      documentDate &&
      expiresOn &&
      expiresOn < documentDate
    )
      throw error(
        422,
        'INVALID_INPUT',
        `«${item.name}»: la fecha de vencimiento no puede ser anterior a la fecha del documento.`,
        [
          {
            path: ['expiresOn'],
            message:
              'La fecha de vencimiento debe ser igual o posterior a la fecha del documento. Corrígela o deja el campo vacío.',
          },
        ],
      );
    if (tags.length > 30)
      throw error(
        422,
        'INVALID_INPUT',
        `«${item.name}» superaría el máximo de 30 etiquetas.`,
      );
    await manager.query(
      `UPDATE public.documents SET name=$2,description=$3,document_date=$4,tags=$5,folder_id=$6,state=$7,
        archived_at=CASE WHEN $8='archive' THEN now() WHEN $8='unarchive' THEN NULL ELSE archived_at END,
        trashed_at=CASE WHEN $8='trash' THEN now() WHEN $8='restore' THEN NULL ELSE trashed_at END,
        expires_on=$10,organization=COALESCE($11,organization),
        organized_at=CASE WHEN $11='organized' AND organization<>'organized' THEN now()
          WHEN $11 IN ('pending','skipped') THEN NULL ELSE organized_at END,
        organized_by=CASE WHEN $11='organized' AND organization<>'organized' THEN $12::uuid
          WHEN $11 IN ('pending','skipped') THEN NULL ELSE organized_by END,
        updated_at=now()
        WHERE id=$1 AND owner_id=$9`,
      [
        id,
        input.name ?? item.name,
        input.description ?? item.description,
        documentDate,
        tags,
        input.folderId ?? item.folderId,
        action === 'approve'
          ? 'published'
          : action === 'reject'
            ? 'rejected'
            : item.state,
        action ?? null,
        scope().owner,
        expiresOn,
        input.organization ?? null,
        actor,
      ],
    );
    if (input.folderId && !item.annexOf)
      await manager.query(
        'UPDATE public.documents SET folder_id=$2,updated_at=now() WHERE annex_of=$1 AND owner_id=$3',
        [id, input.folderId, scope().owner],
      );
    if (action === 'restore' && item.annexOf) {
      const [parent] = await manager.query(
        "SELECT 1 FROM public.documents WHERE id=$1 AND trashed_at IS NULL AND state='published'",
        [item.annexOf],
      );
      // An annex cannot come back under a main document that stays in the trash.
      if (!parent) {
        await manager.query(
          `UPDATE public.documents SET annex_of=NULL,annex_kind=NULL,annex_label=NULL,annex_position=NULL,
            organization='pending',organized_at=NULL,organized_by=NULL WHERE id=$1`,
          [id],
        );
        await record(manager, id, 'annex-unlinked');
      }
    }
    // Moving and marking as organized happen in the same UPDATE, so they succeed or fail together.
    await record(
      manager,
      id,
      action ??
        (input.organization && input.organization !== item.organization
          ? `organization-${input.organization}`
          : input.folderId
            ? 'moved'
            : 'edited'),
    );
  }

  router.patch('/batch', async (req, res) => {
    const { ids, changes } = parse(
      z.strictObject({ ids: z.array(uuid).min(1).max(100), changes: patch }),
      req.body,
    );
    await db.transaction(async (manager) => {
      for (const id of new Set(ids)) await update(manager, id, changes);
    });
    res.sendStatus(204);
  });
  router.get('/:id', async (req, res) => {
    const {
      sha256: _sha,
      submittedBy: _actor,
      ...item
    } = await document(db, parse(uuid, req.params.id));
    res.json(item);
  });
  router.patch('/:id', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const changes = parse(patch, req.body);
    await db.transaction((manager) => update(manager, id, changes));
    res.sendStatus(204);
  });
  router.get('/:id/history', async (req, res) => {
    const id = parse(uuid, req.params.id);
    res.json(
      await db.query(
        `SELECT event.action, actor.name AS actor, member.name AS effective, event.created_at AS "createdAt"
      FROM family_scope.documents item JOIN public.document_history event ON event.document_id=item.id
      LEFT JOIN public.users actor ON actor.id=event.actor_id LEFT JOIN public.users member ON member.id=event.effective_id
      WHERE item.id=$1 AND (item.state='published' OR item.submitted_by=family_scope.actor() OR family_scope.member_role()='administrator')
      ORDER BY event.id DESC LIMIT 50`,
        [id],
      ),
    );
  });
}

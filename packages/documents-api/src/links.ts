import { relationLabels } from '@photos/shared';
import type { Router } from 'express';
import { z } from 'zod';
import { uuid } from './schemas.js';
import type { DocumentServices } from './service.js';

const link = z.strictObject({
  target: uuid,
  kind: z.enum(Object.keys(relationLabels)),
  note: z.string().trim().max(1000).default(''),
});
export function registerLinks(
  router: Router,
  { db, parse, document, missing, denied, error, record }: DocumentServices,
) {
  router.get('/:id/links', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const source = await document(db, id);
    if (source.trashed || source.state !== 'published') throw missing();
    res.json(
      await db.query(
        `SELECT other.id,other.name,other.mime,link.kind,link.note,
 COALESCE(family_scope.member_role()='administrator' OR (family_scope.folder_level(other.folder_id)='organize' AND family_scope.folder_level(origin.folder_id)='organize'),false) AS editable
 FROM public.document_links link
 JOIN family_scope.documents origin ON origin.id=$1
 JOIN family_scope.documents other ON other.id=CASE WHEN link.first_id=$1 THEN link.second_id ELSE link.first_id END
 WHERE (link.first_id=$1 OR link.second_id=$1) AND origin.state='published' AND origin.trashed_at IS NULL
 AND other.state='published' AND other.trashed_at IS NULL ORDER BY lower(other.name),other.id`,
        [id],
      ),
    );
  });
  router.post('/:id/links', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const input = parse(
      z.discriminatedUnion('action', [
        link.extend({ action: z.literal('add') }),
        link.extend({ action: z.literal('edit') }),
        z.strictObject({ action: z.literal('remove'), target: uuid }),
      ]),
      req.body,
    );
    const pair = [id.toLowerCase(), input.target.toLowerCase()].sort();
    if (pair[0] === pair[1])
      throw error(422, 'INVALID_LINK', 'Elige otro documento.');
    await db.transaction(async (manager) => {
      await manager.query(
        'SELECT id FROM public.documents WHERE id=ANY($1::uuid[]) AND owner_id=family_scope.owner() ORDER BY id FOR UPDATE',
        [pair],
      );
      for (const key of pair) {
        const item = await document(manager, key);
        if (item.trashed || item.state !== 'published') throw missing();
        if (!item.canOrganize) throw denied();
        if (input.action === 'add' && item.annexOf)
          throw error(
            422,
            'INVALID_LINK',
            'Los anexos se consultan desde su documento principal.',
          );
      }
      const statement =
        input.action === 'add'
          ? 'INSERT INTO public.document_links(first_id,second_id,kind,note) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING'
          : input.action === 'edit'
            ? 'UPDATE public.document_links SET kind=$3,note=$4 WHERE first_id=$1 AND second_id=$2'
            : 'DELETE FROM public.document_links WHERE first_id=$1 AND second_id=$2';
      const [result] = await manager.query(
        'WITH changed AS (' +
          statement +
          ' RETURNING first_id) SELECT COUNT(*)::int AS count FROM changed',
        input.action === 'remove' ? pair : [...pair, input.kind, input.note],
      );
      if (!result.count)
        throw error(
          409,
          'LINK_CHANGED',
          'El vínculo ya existe o ha cambiado. Actualiza el visor.',
        );
      for (const key of pair)
        await record(manager, key, `link_${input.action}`);
    });
    res.sendStatus(204);
  });
}

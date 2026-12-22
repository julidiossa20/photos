import { pipeline } from 'node:stream/promises';
import type { Router } from 'express';
import { z } from 'zod';

import { uuid } from './schemas.js';
import type { DocumentsDependencies } from './types.js';
import type { DocumentServices } from './service.js';
export function registerDelivery(
  router: Router,
  {
    db,
    scope,
    parse,
    document,
    missing,
    canReadBytes,
    error,
  }: DocumentServices,
  dependencies: DocumentsDependencies,
) {
  router.get('/:id/original', async (req, res) => {
    const item = await document(db, parse(uuid, req.params.id));
    if (!canReadBytes(item)) throw missing();
    const original = await dependencies.original(scope().owner, item.sha256);
    if (original.size !== item.size) {
      original.stream.destroy();
      throw error(
        503,
        'DOCUMENT_ORIGINAL_MISSING',
        'El original no está disponible.',
      );
    }
    res
      .attachment(item.originalName)
      .type('application/octet-stream')
      .set('Content-Length', String(original.size));
    await pipeline(original.stream, res);
  });
  router.get('/:id/text', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const item = await document(db, id);
    if (
      !canReadBytes(item) ||
      !['text/plain', 'text/csv'].includes(item.mime) ||
      item.processing !== 'ready'
    )
      throw missing();
    const [result] = await db.query(
      'SELECT content,text_status AS "textStatus" FROM public.document_processing WHERE document_id=$1',
      [id],
    );
    if (!result) throw missing();
    res.json(result);
  });
  router.get('/:id/pages/:page', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const page = parse(
      z.coerce.number().int().min(1).max(100),
      req.params.page,
    );
    const item = await document(db, id);
    if (
      !canReadBytes(item) ||
      item.processing !== 'ready' ||
      !item.pageCount ||
      page > item.pageCount
    )
      throw missing();
    if (item.mime === 'image/jpeg' || item.mime === 'image/png') {
      const original = await dependencies.original(scope().owner, item.sha256);
      if (original.size !== item.size) {
        original.stream.destroy();
        throw missing();
      }
      res.type(item.mime).set('Content-Length', String(original.size));
      await pipeline(original.stream, res);
    } else {
      const image = await dependencies.page(scope().owner, id, page);
      res.type('image/png');
      await pipeline(image, res);
    }
  });
}

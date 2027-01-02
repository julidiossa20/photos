import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import { validateRoute } from '../../middlewares/validation.js';
import { checkVolume, type StorageSettings } from '../storage/volume.js';

export function healthRoutes(db: DataSource, storage?: StorageSettings) {
  const router = Router();
  router.get('/health', (req, res) => {
    validateRoute(req);
    res.json({ status: 'ok' });
  });
  router.get('/ready', async (req, res) => {
    validateRoute(req);
    try {
      await db.query(`
        SELECT session.family_admin_mode, session.family_effective_user,
          session.family_context_id, member.accepted, account.authorization_epoch,
          permission.level, history.action, contribution.state, removal.state,
          link.media_id, item.id
        FROM public.sessions session
        CROSS JOIN public.family_members member
        CROSS JOIN public.users account
        CROSS JOIN public.family_root_permissions permission
        CROSS JOIN public.family_admin_history history
        CROSS JOIN public.family_contributions contribution
        CROSS JOIN public.family_removals removal
        CROSS JOIN family_scope.family_folder_media link
        CROSS JOIN family_scope.media item
        LIMIT 0
      `);
      const family: unknown[] = await db.query(`
        SELECT 1 FROM public.libraries WHERE personal_owner IS NULL
          AND EXISTS (SELECT 1 FROM public.family_registration WHERE singleton)
        LIMIT 1
      `);
      if (family.length === 0) throw new Error('Falta la biblioteca familiar.');
      await db.query(
        `SELECT access.enabled, settings.currency, activity.operation, account.opening_balance,
          transfer.rate, debt.principal, payment.replaces_id, cashflow.amount, recipe_image.recipe_id
          FROM public.application_access access CROSS JOIN home.settings settings CROSS JOIN home.activity activity
          CROSS JOIN home.accounts account CROSS JOIN home.transfers transfer CROSS JOIN home.debts debt
          CROSS JOIN home.debt_payments payment CROSS JOIN home.cashflow cashflow
          CROSS JOIN home.recipe_images recipe_image LIMIT 0`,
      );
      if (storage)
        await db.query(
          'SELECT media_id FROM public.similarity_queue LIMIT 0 FOR UPDATE SKIP LOCKED',
        );
      if (storage)
        await db.query(`
          SELECT job.photo_hash, document.id, document.mime, folder.id,
            processing.status, favorite.user_id, removal.state, history.action
          FROM processing_jobs job CROSS JOIN family_scope.documents document
          CROSS JOIN family_scope.document_folders folder
          CROSS JOIN public.document_processing processing
          CROSS JOIN public.document_favorites favorite
          CROSS JOIN public.document_removals removal
          CROSS JOIN public.document_history history LIMIT 0
        `);
    } catch {
      throw new HttpError(
        503,
        'NOT_READY',
        'Base de datos no disponible o sin migrar.',
      );
    }
    if (storage) {
      try {
        await checkVolume(storage);
      } catch {
        throw new HttpError(
          503,
          'NOT_READY',
          'Almacenamiento multimedia no disponible.',
        );
      }
    }
    res.json({ status: 'ready' });
  });
  return router;
}

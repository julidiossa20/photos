import { Router } from 'express';
import { registerAnnexes } from './annexes.js';
import { registerDelivery } from './delivery.js';
import { registerFolders } from './folders.js';
import { registerLinks } from './links.js';
import { registerLocalImport } from './local-import.js';
import { registerOrganize } from './organize.js';
import { registerRecords } from './records.js';
import { registerSearch } from './search.js';
import { createDocumentServices } from './service.js';
import type { DocumentsDependencies } from './types.js';
import { createInboxIngest, registerUpload } from './upload.js';

export { detectDocument, documentExtensions } from './formats.js';
/** Inbox ingestion used by resumable upload sessions. */
export const documentsInboxIngest = (dependencies: DocumentsDependencies) =>
  createInboxIngest(createDocumentServices(dependencies), dependencies);
export type {
  DocumentsDependencies,
  LocalImportEntry,
  LocalImportSource,
} from './types.js';
export function documentsRoutes(dependencies: DocumentsDependencies) {
  const router = Router();
  const services = createDocumentServices(dependencies);
  router.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    next();
  });
  registerLocalImport(router, services, dependencies);
  registerFolders(router, services);
  registerSearch(router, services);
  registerUpload(router, services, dependencies);
  registerLinks(router, services);
  registerAnnexes(router, services, dependencies);
  registerOrganize(router, services);
  registerRecords(router, services);
  registerDelivery(router, services, dependencies);
  return router;
}

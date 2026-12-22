import { Router } from 'express';
import { createDocumentServices } from './service.js';
import type { DocumentsDependencies } from './types.js';
import { registerFolders } from './folders.js';
import { registerSearch } from './search.js';
import { registerUpload } from './upload.js';
import { registerRecords } from './records.js';
import { registerDelivery } from './delivery.js';
export { detectDocument, documentExtensions } from './formats.js';
export type { DocumentsDependencies } from './types.js';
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
  registerFolders(router, services);
  registerSearch(router, services);
  registerUpload(router, services, dependencies);
  registerRecords(router, services);
  registerDelivery(router, services, dependencies);
  return router;
}

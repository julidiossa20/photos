import { Router } from 'express';
import { financeRoutes } from './finance.js';
import { createHomeServices, type Options } from './service.js';
import { registerSnapshot } from './snapshot.js';
import { registerSettings } from './settings.js';
import { registerLedger } from './ledger.js';
import { registerBills } from './bills.js';
import { registerPlanning } from './planning.js';
import { registerRecords } from './records.js';
export function homeRoutes(options: Options) {
  const router = Router();
  const services = createHomeServices(options);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  financeRoutes(router, { ...options, log: services.log });
  registerSnapshot(router, services);
  registerSettings(router, services);
  registerLedger(router, services);
  registerBills(router, services);
  registerPlanning(router, services);
  registerRecords(router, services);
  return router;
}

import { Router } from 'express';
import { registerBills } from './bills.js';
import { financeRoutes } from './finance.js';
import { registerLedger } from './ledger.js';
import { registerPlanning } from './planning.js';
import { registerReceipts } from './receipts.js';
import { registerRecords } from './records.js';
import { registerReminders } from './reminders.js';
import { createHomeServices, type Options } from './service.js';
import { registerSettings } from './settings.js';
import { registerSnapshot } from './snapshot.js';

export {
  linkReceipt,
  type ReceiptScope,
  receiptTargetState,
} from './receipts.js';
export { buildReminderFeed, type ReminderFeed } from './reminders.js';
export function homeRoutes(options: Options) {
  const router = Router();
  const services = createHomeServices(options);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  financeRoutes(router, { ...options, log: services.log });
  registerReminders(router, services);
  registerSnapshot(router, services);
  registerSettings(router, services);
  registerLedger(router, services);
  registerBills(router, services);
  registerPlanning(router, services);
  registerReceipts(router, services);
  registerRecords(router, services);
  return router;
}

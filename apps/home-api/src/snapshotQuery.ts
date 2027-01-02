import { z } from 'zod';
import { countryCode, currencyCode } from './finance.js';

import { collection, day, month, uuid, views } from './schemas.js';
import { windowStart } from './service.js';
export const snapshotQuery = z.strictObject({
  month: month.default(windowStart),
  q: z.string().trim().max(120).optional(),
  view: z
    .enum(Object.keys(views) as [keyof typeof views, ...(keyof typeof views)[]])
    .default('start'),
  group: collection.optional(),
  offset: z.coerce.number().int().min(0).max(10000000).default(0),
  list: uuid.optional(),
  kind: z.enum(['income', 'expense']).optional(),
  category: uuid.optional(),
  billState: z
    .enum([
      'pending',
      'scheduled',
      'received',
      'upcoming',
      'cancelled',
      'overdue',
      'paid',
      'all',
    ])
    .optional(),
  today: day.optional(),
  from: day.optional(),
  to: day.optional(),
  lookup: z.string().trim().max(120).optional(),
  country: countryCode.optional(),
  currency: currencyCode.optional(),
  debt: uuid.optional(),
});
export type SnapshotQuery = z.infer<typeof snapshotQuery>;

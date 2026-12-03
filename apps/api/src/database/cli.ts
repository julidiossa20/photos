import { z } from 'zod';
import { postgresUrl } from '../config/env.js';
import { makeDataSource } from './data-source.js';

const action = process.argv[2];
if (action !== 'run' && action !== 'revert')
  throw new Error('Usa run o revert');
if (action === 'revert' && process.env.DB_ALLOW_REVERT !== 'yes') {
  throw new Error(
    'La reversión puede eliminar datos. Revisa la migración y confirma con DB_ALLOW_REVERT=yes.',
  );
}
const config = z
  .object({
    DATABASE_URL: postgresUrl,
    DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  })
  .parse(process.env);
const db = await makeDataSource(config).initialize();
try {
  if (action === 'run')
    console.log((await db.runMigrations()).map(({ name }) => name));
  else await db.undoLastMigration();
} finally {
  await db.destroy();
}

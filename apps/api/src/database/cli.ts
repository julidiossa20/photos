import { z } from 'zod';
import { postgresUrl } from '../config/env.js';
import { makeDataSource } from './data-source.js';
import { pruneSessions } from './prune-sessions.js';

const [action, ...options] = process.argv.slice(2);
const apply = options.length === 1 && options[0] === '--apply';
if (
  (action !== 'run' && action !== 'revert' && action !== 'prune-sessions') ||
  (options.length > 0 && !(action === 'prune-sessions' && apply))
)
  throw new Error('Usa run, revert o prune-sessions [--apply]');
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
  else if (action === 'revert') await db.undoLastMigration();
  else console.log(await pruneSessions(db, { apply }));
} finally {
  await db.destroy();
}

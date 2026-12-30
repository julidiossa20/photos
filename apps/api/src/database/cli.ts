import { z } from 'zod';
import { postgresUrl } from '../config/env.js';
import { makeDataSource } from './data-source.js';
import { pruneSessions } from './prune-sessions.js';

const [action, ...options] = process.argv.slice(2);
const apply = options.length === 1 && options[0] === '--apply';
if (
  !['run', 'status', 'revert', 'prune-sessions'].includes(action ?? '') ||
  (options.length > 0 && !(action === 'prune-sessions' && apply))
)
  throw new Error('Usa run, status, revert o prune-sessions [--apply]');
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
  if (action === 'status' || action === 'run') {
    const expected = db.migrations.map(
      (migration) => migration.constructor.name,
    );
    const [catalog] = await db.query(
      "SELECT to_regclass('public.migrations') IS NOT NULL AS present",
    );
    const applied: { name: string }[] = catalog.present
      ? await db.query('SELECT name FROM public.migrations ORDER BY id')
      : [];
    if (!applied.length) {
      const [existing] = await db.query(`
        SELECT EXISTS (
          SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname IN ('public', 'family_scope', 'home')
            AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
            AND c.oid <> coalesce(to_regclass('public.migrations')::oid, 0)
        ) AS occupied
      `);
      if (existing.occupied)
        throw new Error(
          'Base ocupada sin historial. Revisa el origen de los datos.',
        );
    }
    if (applied.some((row, index) => row.name !== expected[index]))
      throw new Error(
        'Historial incompatible. Conserva la base y revisa la versión instalada.',
      );
    if (action === 'status')
      console.log(JSON.stringify({ pending: expected.slice(applied.length) }));
  }
  if (action === 'run')
    console.log((await db.runMigrations()).map(({ name }) => name));
  else if (action === 'revert') await db.undoLastMigration();
  else if (action === 'prune-sessions')
    console.log(await pruneSessions(db, { apply }));
} finally {
  await db.destroy();
}

import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { storageSettings } from '../storage/settings.js';
import { reconcileMetadataSnapshots } from './snapshots.js';

try {
  const config = readConfig();
  const storage = storageSettings(config);
  const [command, flag, ...args] = process.argv.slice(2);
  if (
    !storage ||
    command !== 'reconcile' ||
    (flag && flag !== '--rebuild') ||
    args.length
  )
    throw new Error(
      'Configura el volumen y usa catalog reconcile [--rebuild].',
    );
  const db = await makeDataSource(config).initialize();
  try {
    if (flag === '--rebuild')
      await db.query(
        'UPDATE media SET snapshot_pending = true WHERE NOT snapshot_pending',
      );
    const result = await reconcileMetadataSnapshots(db, storage);
    console.log(JSON.stringify(result));
    if (result.failed) process.exitCode = 1;
  } finally {
    await db.destroy();
  }
} catch {
  console.error(
    'No se pudo reconciliar el catálogo. Comprueba PostgreSQL y el volumen.',
  );
  process.exitCode = 1;
}

import { z } from 'zod';
import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { maintenanceCatalog } from '../family/maintenance.js';
import { importLooseFiles } from '../imports/loose-files.js';
import { inspectLibraryStorage } from '../storage/reconcile.js';
import { storageSettings } from '../storage/settings.js';
import { reviewGpsBatch } from './gps-repair.js';
import { recoverLegacyCatalog } from './recover-legacy.js';
import { reconcileMetadataSnapshots } from './snapshots.js';

try {
  const config = readConfig();
  const storage = storageSettings(config);
  const [command, ...args] = process.argv.slice(2);
  if (!storage) throw new Error('Configura el volumen multimedia.');
  const db = await makeDataSource(config).initialize();
  try {
    if (command === 'inspect' && args.length === 0) {
      console.log(
        JSON.stringify(await inspectLibraryStorage(db, storage), null, 2),
      );
    } else if (
      command === 'reconcile' &&
      (args.length === 0 || (args.length === 1 && args[0] === '--rebuild'))
    ) {
      if (args[0])
        await db.query(
          'UPDATE media SET snapshot_pending = true WHERE NOT snapshot_pending',
        );
      const result = await reconcileMetadataSnapshots(db, storage);
      console.log(JSON.stringify(result));
      if (result.failed) process.exitCode = 1;
    } else if (
      command === 'recover-legacy' &&
      args.length === 2 &&
      args[0] &&
      args[1]
    ) {
      console.log(
        JSON.stringify(
          await recoverLegacyCatalog(db, storage, args[0], args[1]),
        ),
      );
    } else if (command === 'gps-preview' || command === 'gps-apply') {
      const [actor, cursor, count, token, ...extra] = args;
      if (extra.length || (command === 'gps-apply') !== Boolean(token))
        throw new Error('Confirma un lote previamente simulado.');
      const report = await reviewGpsBatch(
        db,
        storage,
        z.uuid().parse(actor),
        cursor === '-' ? null : z.uuid().parse(cursor),
        z.coerce.number().int().min(1).max(25).parse(count),
        token
          ? z
              .string()
              .regex(/^[a-f0-9]{64}$/)
              .parse(token)
          : undefined,
      );
      console.log(JSON.stringify(report, null, 2));
    } else if (command === 'add') {
      const [ownerId, batchId, ...inputs] = args;
      if (!ownerId || !batchId || !inputs.length)
        throw new Error('Argumentos incompletos.');
      const controller = new AbortController();
      const cancel = () => controller.abort();
      process.once('SIGINT', cancel);
      process.once('SIGTERM', cancel);
      try {
        const result = await importLooseFiles(db, storage, {
          ownerId: await maintenanceCatalog(db, ownerId),
          importedBy: ownerId,
          batchId,
          inputs,
          signal: controller.signal,
        });
        console.log(JSON.stringify(result));
        if (result.failed || result.cancelled) process.exitCode = 1;
      } finally {
        process.off('SIGINT', cancel);
        process.off('SIGTERM', cancel);
      }
    } else {
      throw new Error('Comando inválido.');
    }
  } finally {
    await db.destroy();
  }
} catch {
  console.error(
    'Comprueba PostgreSQL y el volumen. Para GPS usa catalog gps-preview <administrador> <cursor|-> <1-25> o catalog gps-apply <administrador> <cursor|-> <1-25> <confirmación>. Si el lote cambió, vuelve a simularlo.',
  );
  process.exitCode = 1;
}

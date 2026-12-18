import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { maintenanceCatalog } from '../family/maintenance.js';
import { storageSettings } from '../storage/settings.js';
import { importTakeout } from './takeout-import.js';
import { inspectTakeout } from './takeout-inventory.js';

const [action, ...args] = process.argv.slice(2);
try {
  if (action === 'inspect' && args.length) {
    console.log(JSON.stringify(await inspectTakeout(args), null, 2));
  } else if (action === 'run') {
    const [ownerId, jobId, ...parts] = args;
    if (!ownerId || !jobId || !parts.length)
      throw new Error('Argumentos incompletos.');
    const config = readConfig();
    const storage = storageSettings(config);
    if (!storage) throw new Error('El volumen multimedia no está configurado.');
    const db = await makeDataSource(config).initialize();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.once('SIGINT', cancel);
    process.once('SIGTERM', cancel);
    try {
      const report = await importTakeout(db, storage, {
        ownerId: await maintenanceCatalog(db, ownerId),
        importedBy: ownerId,
        jobId,
        parts,
        signal: controller.signal,
      });
      console.log(JSON.stringify(report, null, 2));
      if (report.status !== 'finished') process.exitCode = 1;
    } finally {
      process.off('SIGINT', cancel);
      process.off('SIGTERM', cancel);
      await db.destroy();
    }
  } else {
    throw new Error('Argumentos incompletos.');
  }
} catch {
  console.error(
    'Comprueba las fuentes, los límites y el volumen. Uso: takeout inspect <partes> o takeout run <administrador> <lote> <partes>.',
  );
  process.exitCode = 1;
}

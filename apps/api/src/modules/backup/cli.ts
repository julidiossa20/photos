import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { storageSettings } from '../storage/settings.js';
import { exportLibrary, verifyLibraryExport } from './library.js';

try {
  const [command, first, second, ...extra] = process.argv.slice(2);
  if (command === 'verify' && first && !second) {
    console.log(JSON.stringify(await verifyLibraryExport(first)));
  } else if (command === 'export' && first && second && !extra.length) {
    const config = readConfig();
    const storage = storageSettings(config);
    if (!storage) throw new Error('Configura el volumen multimedia.');
    const db = await makeDataSource(config).initialize();
    try {
      await exportLibrary(db, storage, first, second);
      console.log(JSON.stringify(await verifyLibraryExport(second)));
    } finally {
      await db.destroy();
    }
  } else {
    throw new Error('Argumentos inválidos.');
  }
} catch {
  console.error(
    'Comprueba el catálogo y el destino. Uso: backup export <propietario> <directorio-nuevo> o backup verify <directorio>.',
  );
  process.exitCode = 1;
}

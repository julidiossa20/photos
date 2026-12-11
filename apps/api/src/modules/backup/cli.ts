import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { storageSettings } from '../storage/settings.js';
import { exportLibrary, verifyLibraryExport } from './library.js';
import { restoreLibrary } from './restore.js';

try {
  const [command, first, second, ...extra] = process.argv.slice(2);
  if (command === 'verify' && first && !second) {
    console.log(JSON.stringify(await verifyLibraryExport(first)));
  } else if (
    first &&
    second &&
    (((command === 'export' || command === 'export-family') && !extra.length) ||
      (command === 'restore' && extra.length === 1 && extra[0] === '--offline'))
  ) {
    const config = readConfig();
    const storage = storageSettings(config);
    if (!storage) throw new Error('Configura el volumen multimedia.');
    const db = await makeDataSource(config).initialize();
    try {
      if (command === 'export' || command === 'export-family') {
        const [family]: { id: string }[] =
          command === 'export-family'
            ? await db.query(
                'SELECT id FROM libraries WHERE personal_owner IS NULL',
              )
            : [];
        if (command === 'export-family' && !family)
          throw new Error('No existe una biblioteca familiar.');
        await exportLibrary(
          db,
          storage,
          family?.id ?? first,
          second,
          family ? first : undefined,
        );
        console.log(JSON.stringify(await verifyLibraryExport(second)));
      } else {
        const result = await restoreLibrary(db, storage, first, second);
        console.log(JSON.stringify(result));
        if (result.snapshots.failed) process.exitCode = 1;
      }
    } finally {
      await db.destroy();
    }
  } else {
    throw new Error('Argumentos inválidos.');
  }
} catch {
  console.error(
    'Uso: backup export <propietario> <directorio-nuevo>, backup export-family <administrador-familiar> <directorio-nuevo>, backup verify <directorio> o backup restore <propietario-destino> <directorio> --offline.',
  );
  process.exitCode = 1;
}

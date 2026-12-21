import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { storageSettings } from '../storage/settings.js';
import { checkVolume } from '../storage/volume.js';
import {
  assertCatalogFiles,
  exportEcosystem,
  unpackEcosystem,
  verifyEcosystem,
} from './ecosystem.js';
import { exportLibrary, verifyLibraryExport } from './library.js';
import { restoreLibrary } from './restore.js';

try {
  const [command, first, second, ...extra] = process.argv.slice(2);
  if (command === 'verify-ecosystem' && first && !second) {
    console.log(JSON.stringify(await verifyEcosystem(first)));
  } else if (
    command === 'unpack-ecosystem' &&
    first &&
    second &&
    extra.length === 1 &&
    extra[0] === '--offline'
  ) {
    console.log(JSON.stringify(await unpackEcosystem(first, second)));
  } else if (
    command === 'export-ecosystem' &&
    first &&
    second &&
    extra.length === 1 &&
    extra[0] === '--offline'
  ) {
    const config = readConfig();
    const storage = storageSettings(config);
    if (!storage) throw new Error('Configura el volumen multimedia.');
    const dev = await checkVolume(storage);
    const database = await makeDataSource(config).initialize();
    try {
      await assertCatalogFiles(database, storage.root, dev);
    } finally {
      await database.destroy();
    }
    console.log(
      JSON.stringify(await exportEcosystem(storage.root, first, second)),
    );
  } else if (command === 'verify' && first && !second) {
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
} catch (failure) {
  if (process.argv[2]?.endsWith('-ecosystem') && failure instanceof Error)
    console.error(failure.message);
  console.error(
    'Uso: backup export, export-family (ecosistema portable), verify o restore. Para la copia integral: export-ecosystem <dump> <directorio-nuevo> --offline, verify-ecosystem <directorio> o unpack-ecosystem <directorio> <destino-nuevo> --offline.',
  );
  process.exitCode = 1;
}

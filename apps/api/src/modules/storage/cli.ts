import { statfs } from 'node:fs/promises';
import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { storageSettings } from './settings.js';
import { checkVolume, cleanTemporaries, initializeVolume } from './volume.js';

try {
  const config = readConfig();
  const settings = storageSettings(config);
  if (!settings) throw new Error('Configura MEDIA_ROOT y MEDIA_VOLUME_ID.');
  const [command, confirmation] = process.argv.slice(2);
  if (command === 'init') {
    await initializeVolume(settings);
    console.log('Volumen multimedia inicializado.');
  } else if (command === 'check') {
    await checkVolume(settings);
    console.log('Volumen multimedia disponible.');
  } else if (command === 'status') {
    await checkVolume(settings);
    const disk = await statfs(settings.root, { bigint: true });
    const db = await makeDataSource(config).initialize();
    try {
      const [imports, processing] = await Promise.all([
        db.query(
          'SELECT status, count(*)::text AS count FROM import_jobs GROUP BY status ORDER BY status',
        ),
        db.query(
          'SELECT status, count(*)::text AS count FROM processing_jobs GROUP BY status ORDER BY status',
        ),
      ]);
      console.log(
        JSON.stringify({
          freeBytes: String(disk.bavail * disk.bsize),
          totalBytes: String(disk.blocks * disk.bsize),
          imports,
          processing,
        }),
      );
    } finally {
      await db.destroy();
    }
  } else if (command === 'clean-temporaries' && confirmation === '--offline') {
    console.log(`Temporales retirados: ${await cleanTemporaries(settings)}`);
  } else {
    throw new Error('Usa init, check, status o clean-temporaries --offline.');
  }
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message
      : 'Error del almacenamiento multimedia.',
  );
  process.exitCode = 1;
}

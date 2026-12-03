import { readConfig } from '../../config/env.js';
import { storageSettings } from './settings.js';
import { checkVolume, cleanTemporaries, initializeVolume } from './volume.js';

try {
  const settings = storageSettings(readConfig());
  if (!settings) throw new Error('Configura MEDIA_ROOT y MEDIA_VOLUME_ID.');
  const [command, confirmation] = process.argv.slice(2);
  if (command === 'init') {
    await initializeVolume(settings);
    console.log('Volumen multimedia inicializado.');
  } else if (command === 'check') {
    await checkVolume(settings);
    console.log('Volumen multimedia disponible.');
  } else if (command === 'clean-temporaries' && confirmation === '--offline') {
    console.log(`Temporales retirados: ${await cleanTemporaries(settings)}`);
  } else {
    throw new Error('Usa init, check o clean-temporaries --offline.');
  }
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message
      : 'Error del almacenamiento multimedia.',
  );
  process.exitCode = 1;
}

import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { extractMetadata, MetadataError } from './extract.js';

try {
  const [file, output, ...rest] = process.argv.slice(2);
  if (!file || !output || rest.length)
    throw new Error('Uso: metadata <original> <archivo-json-nuevo>');
  const { metadata } = await extractMetadata(resolve(file));
  await writeFile(resolve(output), `${JSON.stringify(metadata, null, 2)}\n`, {
    flag: 'wx',
    mode: 0o600,
  });
  console.log('Metadatos normalizados guardados.');
} catch (error) {
  console.error(
    error instanceof MetadataError
      ? error.message
      : 'Indica un original y una ruta JSON privada que todavía no exista.',
  );
  process.exitCode = 1;
}

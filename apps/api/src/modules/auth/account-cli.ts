import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { resetPassword } from './account-management.js';

async function passwordFromStdin() {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    const data = Buffer.from(chunk);
    bytes += data.length;
    if (bytes > 514) throw new Error('Entrada demasiado larga.');
    chunks.push(data);
  }
  return Buffer.concat(chunks)
    .toString('utf8')
    .replace(/\r?\n$/, '');
}

try {
  const [command, user, ...extra] = process.argv.slice(2);
  if (
    command !== 'reset-password' ||
    !user ||
    extra.length ||
    process.stdin.isTTY
  )
    throw new Error('Argumentos inválidos.');
  const password = await passwordFromStdin();
  const db = await makeDataSource(readConfig()).initialize();
  try {
    await resetPassword(db, user, password);
    console.log('Contraseña actualizada y sesiones revocadas.');
  } finally {
    await db.destroy();
  }
} catch {
  process.exitCode = 1;
  console.error(
    'Comprueba la conexión, el UUID y la contraseña de 12 a 128 caracteres recibida por stdin.',
  );
}

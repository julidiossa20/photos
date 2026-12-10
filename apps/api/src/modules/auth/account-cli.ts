import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { HttpError } from '../../common/errors.js';
import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { resetPassword } from './account-management.js';

async function passwordFromTerminal() {
  const output = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const terminal = createInterface({
    input: process.stdin,
    output,
    terminal: true,
    historySize: 0,
  });
  const abort = new AbortController();
  terminal.on('SIGINT', () => abort.abort());
  terminal.on('close', () => abort.abort());
  try {
    process.stderr.write(
      'Nueva contraseña (12 a 128 caracteres, entrada oculta): ',
    );
    const password = await terminal.question('', { signal: abort.signal });
    process.stderr.write('\nConfirma la contraseña: ');
    const confirmation = await terminal.question('', { signal: abort.signal });
    if (password !== confirmation)
      throw new Error('Las contraseñas no coinciden.');
    return password;
  } finally {
    terminal.close();
    process.stderr.write('\n');
  }
}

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
  const [command, account, ...extra] = process.argv.slice(2);
  const config = readConfig();
  if (command !== 'reset-password' || !account || extra.length)
    throw new Error(
      'Usa reset-password <correo o UUID> para una cuenta familiar. Activa o recupera el administrador desde Crear cuenta.',
    );
  const password = await (process.stdin.isTTY
    ? passwordFromTerminal()
    : passwordFromStdin());
  const db = await makeDataSource(config).initialize();
  try {
    await resetPassword(db, account, password);
    console.log('Contraseña actualizada y sesiones revocadas.');
  } finally {
    await db.destroy();
  }
} catch (error) {
  process.exitCode = 1;
  console.error(
    error instanceof HttpError && error.code === 'ADMIN_PASSWORD_MANAGED'
      ? error.message
      : 'Usa reset-password <correo o UUID> para una cuenta familiar. Comprueba la conexión y confirma una contraseña de 12 a 128 caracteres. Para el administrador, usa Crear cuenta.',
  );
}

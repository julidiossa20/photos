import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { grantAdmin, resetPassword } from './account-management.js';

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
  const [command, user, ...extra] = process.argv.slice(2);
  if (
    (command !== 'reset-password' && command !== 'grant-admin') ||
    !user ||
    extra.length
  )
    throw new Error(
      'Usa reset-password <correo o UUID> o grant-admin <correo o UUID>.',
    );
  const password =
    command === 'reset-password'
      ? await (process.stdin.isTTY
          ? passwordFromTerminal()
          : passwordFromStdin())
      : undefined;
  const db = await makeDataSource(readConfig()).initialize();
  try {
    if (password !== undefined) {
      await resetPassword(db, user, password);
      console.log('Contraseña actualizada y sesiones revocadas.');
    } else {
      const changed = await grantAdmin(db, user);
      console.log(
        changed
          ? 'Rol de administrador asignado. Vuelve a iniciar sesión.'
          : 'La cuenta ya tiene el rol de administrador.',
      );
    }
  } finally {
    await db.destroy();
  }
} catch {
  process.exitCode = 1;
  console.error(
    'No se aplicó la operación. Comprueba el correo o UUID, la conexión y, si vas a restablecerla, confirma una contraseña de 12 a 128 caracteres.',
  );
}

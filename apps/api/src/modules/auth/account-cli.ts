import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { z } from 'zod';
import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { grantAdmin, resetPassword } from './account-management.js';
import { bootstrapAdmin } from './bootstrap-admin.js';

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
  const user =
    account ??
    (command === 'bootstrap-admin' ? config.PHOTOS_ADMIN_EMAIL : undefined);
  if (
    (command !== 'reset-password' &&
      command !== 'grant-admin' &&
      command !== 'bootstrap-admin') ||
    !user ||
    extra.length
  )
    throw new Error(
      'Usa bootstrap-admin [correo], reset-password <correo o UUID> o grant-admin <correo o UUID>.',
    );
  const password =
    command !== 'grant-admin'
      ? await (process.stdin.isTTY
          ? passwordFromTerminal()
          : passwordFromStdin())
      : undefined;
  const db = await makeDataSource(config).initialize();
  try {
    if (command === 'bootstrap-admin' && password !== undefined) {
      const email = z.email().max(254).parse(user.trim().toLowerCase());
      const created = await bootstrapAdmin(db, email, async () => password);
      console.log(
        created
          ? 'Administrador inicial configurado. Ya puedes iniciar sesión.'
          : 'La instalación ya tiene un administrador inicial. Usa reset-password para recuperar el acceso.',
      );
    } else if (password !== undefined) {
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

// Signing keys for private Android releases, one per identity (applicationId). Windows and Linux.
//   npm run android:signing [-- init] [--app-id id] [--docker]   create the key of an identity if it does not exist
//   npm run android:signing -- status                             list identities, aliases and signer fingerprints
//   npm run android:signing -- backup [--app-id id] [--output f]  encrypted recovery copy (AES-256-GCM + scrypt)
//   npm run android:signing -- restore --input f                  restore the identities missing here
//   npm run android:signing -- adopt --app-id id --keystore f     import an existing PKCS12 keystore
// Keys live in <signing dir>/keystores (default ~/.photos-android/keystores). Secrets are never printed.
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import {
  androidConfigDir,
  clean,
  defaultKeyAlias,
  isInside,
  keystoreFileName,
  loadAndroidEnv,
  restrictToOwner,
  root,
  runMain,
  signingDir,
} from './android-env.mjs';
import {
  backupPayload,
  createKeystore,
  decryptBackup,
  dockerJdkImage,
  encryptBackup,
  ensurePrivateDir,
  findKeytool,
  keystorePaths,
  listKeystores,
  minPassphraseLength,
  readKeystore,
  readSigner,
  restoreKeys,
  signingEnvText,
  writeSecret,
} from './lib/android-keystores.mjs';

async function ask(rl, question) {
  return /^(s|si|sí|y|yes)$/i.test((await rl.question(question)).trim());
}

function promptHidden(question) {
  const { stdin, stdout } = process;
  if (!stdin.isTTY)
    return Promise.reject(new Error('Se necesita una terminal interactiva.'));
  stdout.write(question);
  return new Promise((resolvePrompt, reject) => {
    let value = '';
    const finish = (error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stdout.write('\n');
      if (error) reject(error);
      else resolvePrompt(value);
    };
    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u0003') return finish(new Error('Cancelado.'));
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else value += char;
      }
    };
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    stdin.on('data', onData);
  });
}

async function readPassphrase({ confirm }) {
  const fromEnv = clean(process.env.ANDROID_BACKUP_PASSPHRASE);
  if (fromEnv) return fromEnv;
  const first = await promptHidden(
    `Frase de recuperación (mínimo ${minPassphraseLength} caracteres): `,
  );
  if (confirm && first !== (await promptHidden('Repite la frase: ')))
    throw new Error('Las frases no coinciden.');
  return first;
}

async function chooseRunner(env, values) {
  if (values.docker) return 'docker';
  const local = findKeytool(env);
  if (local) return local;
  console.log(
    `No se encontró keytool (JDK) en JAVA_HOME ni en el PATH.\nSe puede usar Docker con la imagen ${dockerJdkImage}: monta solo la carpeta de claves y recibe la contraseña por variable de entorno.`,
  );
  if (process.stdin.isTTY) {
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      if (await ask(rl, '¿Usar Docker? [s/N] ')) return 'docker';
    } finally {
      rl.close();
    }
  }
  throw new Error('Instala un JDK 21 (keytool) o repite con --docker.');
}

function appIdOf(values, env) {
  return clean(values['app-id']) ?? env.ANDROID_APP_ID;
}

function printNext(key) {
  console.log(
    [
      `Identidad: ${key.applicationId}`,
      `Huella SHA-256 del firmante: ${key.signerSha256 ?? '(desconocida)'}`,
      '',
      'Siguientes pasos:',
      '  1. Crea la copia de recuperación cifrada: npm run android:signing -- backup',
      '  2. Guarda esa copia y su frase por separado (gestor de contraseñas y USB cifrado).',
    ].join('\n'),
  );
}

async function init(values) {
  const env = loadAndroidEnv();
  const applicationId = appIdOf(values, env);
  const current = readKeystore(applicationId, { env });
  if (current.exists) {
    console.log(
      `Ya existe la clave de ${applicationId} (${current.keystoreFile}). No se modifica.`,
    );
    printNext(current);
    return;
  }
  console.log(
    `No hay clave para ${applicationId}. Se creará una nueva (PKCS12, RSA 4096, alias ${defaultKeyAlias}) en ${current.keystoreFile}.`,
  );
  if (process.stdin.isTTY) {
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      if (!(await ask(rl, '¿Continuar? [s/N] '))) throw new Error('Cancelado.');
    } finally {
      rl.close();
    }
  }
  const key = await createKeystore(applicationId, {
    env,
    runner: await chooseRunner(env, values),
    dname: clean(values.dname),
  });
  console.log(`Clave creada en ${key.keystoreFile}.`);
  printNext(key);
}

async function status() {
  const env = loadAndroidEnv();
  const keys = listKeystores({ env });
  console.log(`Carpeta de claves: ${join(signingDir(env), 'keystores')}`);
  if (!keys.length)
    console.log('Sin claves. Crea una con npm run android:signing.');
  for (const key of keys)
    console.log(
      `- ${key.applicationId}: ${key.ready ? 'lista' : 'incompleta (falta la contraseña)'}, alias ${key.keyAlias}${key.signerSha256 ? `, firmante ${key.signerSha256}` : ''}`,
    );
  const legacy = join(signingDir(env), keystoreFileName);
  if (existsSync(legacy))
    console.log(
      `Hay un almacén de la versión anterior (${legacy}). Asígnalo a su identidad con: npm run android:signing -- adopt --app-id <applicationId> --keystore "${legacy}"`,
    );
}

async function backup(values) {
  const env = loadAndroidEnv();
  const keys = values['app-id']
    ? [readKeystore(values['app-id'], { env })]
    : listKeystores({ env });
  if (!keys.length || keys.some((key) => !key.exists))
    throw new Error(
      'No hay claves que copiar. Ejecuta antes npm run android:signing.',
    );
  const date = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const output = resolve(
    values.output ?? `photos-android-signing-${date}.backup.json`,
  );
  if (isInside(root, output) && !isInside(androidConfigDir(), output))
    throw new Error('Guarda la copia fuera del repositorio (usa --output).');
  const payload = backupPayload(keys);
  const passphrase = await readPassphrase({ confirm: true });
  writeSecret(
    output,
    `${JSON.stringify(encryptBackup(payload, passphrase), null, 2)}\n`,
  );
  console.log(
    `Copia cifrada de ${keys.map((key) => key.applicationId).join(', ')}: ${output}\nGuárdala fuera de este equipo y la frase en otro lugar. Sin la frase no se puede recuperar.`,
  );
}

async function restore(values) {
  if (!values.input) throw new Error('Indica la copia con --input.');
  const env = loadAndroidEnv();
  const payload = decryptBackup(
    JSON.parse(readFileSync(values.input, 'utf8')),
    await readPassphrase({ confirm: false }),
  );
  const { restored, skipped } = restoreKeys(payload, { env });
  if (restored.length) console.log(`Restauradas: ${restored.join(', ')}.`);
  if (skipped.length)
    console.log(`Ya existían y no se tocan: ${skipped.join(', ')}.`);
}

async function adopt(values) {
  if (!values['app-id'] || !values.keystore)
    throw new Error(
      'Usa adopt --app-id <applicationId> --keystore <archivo.p12>.',
    );
  const env = loadAndroidEnv();
  const paths = keystorePaths(values['app-id'], { env });
  if (existsSync(paths.keystoreFile) || existsSync(paths.configFile))
    throw new Error(`${values['app-id']} ya tiene clave. No se sobrescribe.`);
  const source = resolve(values.keystore);
  const password =
    clean(process.env.ANDROID_KEYSTORE_PASSWORD) ??
    (await promptHidden('Contraseña del almacén: '));
  const alias = clean(values.alias) ?? defaultKeyAlias;
  const signerSha256 = await readSigner(
    await chooseRunner(env, values),
    source,
    password,
    alias,
  );
  ensurePrivateDir(paths.dir);
  copyFileSync(source, paths.keystoreFile);
  restrictToOwner(paths.keystoreFile);
  writeSecret(
    paths.configFile,
    signingEnvText({
      applicationId: values['app-id'],
      password,
      alias,
      signerSha256,
    }),
  );
  printNext(readKeystore(values['app-id'], { env }));
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      'app-id': { type: 'string' },
      alias: { type: 'string' },
      docker: { type: 'boolean', default: false },
      dname: { type: 'string' },
      input: { type: 'string' },
      keystore: { type: 'string' },
      output: { type: 'string' },
    },
    strict: true,
  });
  const [command = 'init'] = positionals;
  const commands = { init, status, backup, restore, adopt };
  if (!commands[command])
    throw new Error(
      'Uso: npm run android:signing -- [init|status|backup|restore|adopt]',
    );
  await commands[command](values);
}

runMain(import.meta.url, main);

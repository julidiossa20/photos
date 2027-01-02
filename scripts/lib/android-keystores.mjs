// One signing key per Android identity (applicationId), outside the repository:
//   <signing dir>/keystores/<applicationId>.p12   PKCS12 keystore (owner-only)
//   <signing dir>/keystores/<applicationId>.env   its password, alias and signer fingerprint (owner-only)
// Only release builds read them; debug builds never do. Secrets are never printed.
import { spawn, spawnSync } from 'node:child_process';
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
  X509Certificate,
} from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import {
  checkApplicationId,
  clean,
  defaultKeyAlias,
  readEnvFile,
  restrictToOwner,
  signingDir,
} from '../android-env.mjs';

export const backupFormat = 'photos-android-signing-backup';
export const dockerJdkImage = 'eclipse-temurin:21-jdk-jammy';
const passwordEnv = 'PHOTOS_KEYSTORE_PASSWORD';
export const minPassphraseLength = 16;
const scryptParams = { N: 2 ** 17, r: 8, p: 1 };

export { checkApplicationId };

export function keystoresDir(env = process.env) {
  return join(signingDir(env), 'keystores');
}

export function keystorePaths(applicationId, { env = process.env } = {}) {
  const id = checkApplicationId(applicationId);
  const dir = keystoresDir(env);
  return {
    dir,
    keystoreFile: join(dir, `${id}.p12`),
    configFile: join(dir, `${id}.env`),
  };
}

export function keystoreExists(applicationId, env = process.env) {
  return existsSync(keystorePaths(applicationId, { env }).keystoreFile);
}

/**
 * Signing data of one identity (secret values: never log them).
 * Returns { applicationId, keystoreFile, configFile, keystorePassword?, keyAlias, keyPassword?, signerSha256?, exists, ready }.
 */
export function readKeystore(applicationId, { env = process.env } = {}) {
  const id = checkApplicationId(applicationId);
  const paths = keystorePaths(id, { env });
  const values = readEnvFile(paths.configFile);
  const exists = existsSync(paths.keystoreFile);
  const keystorePassword = clean(values.ANDROID_KEYSTORE_PASSWORD);
  return {
    applicationId: id,
    ...paths,
    keystorePassword,
    keyAlias: clean(values.ANDROID_KEY_ALIAS) ?? defaultKeyAlias,
    keyPassword: clean(values.ANDROID_KEY_PASSWORD) ?? keystorePassword,
    signerSha256: clean(values.ANDROID_KEYSTORE_SIGNER_SHA256)?.toLowerCase(),
    exists,
    ready: exists && Boolean(keystorePassword),
  };
}

/** Identities with a keystore in the signing folder. */
export function listKeystores({ env = process.env } = {}) {
  const dir = keystoresDir(env);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.p12'))
    .map((name) => name.slice(0, -4))
    .filter((id) => {
      try {
        return Boolean(checkApplicationId(id));
      } catch {
        return false;
      }
    })
    .map((id) => readKeystore(id, { env }));
}

export function generatePassword() {
  return randomBytes(32).toString('base64url');
}

export function signingEnvText({
  applicationId,
  password,
  alias,
  signerSha256,
}) {
  const quote = (value) => {
    if (/[\r\n']/.test(value))
      throw new Error(
        'La contraseña contiene comillas simples o saltos de línea.',
      );
    return `'${value}'`;
  };
  return [
    '# Photos Android: firma de publicación. Secreto: no lo compartas ni lo subas a Git.',
    `ANDROID_APP_ID=${applicationId}`,
    `ANDROID_KEYSTORE_PASSWORD=${quote(password)}`,
    `ANDROID_KEY_ALIAS=${quote(alias)}`,
    signerSha256 && `ANDROID_KEYSTORE_SIGNER_SHA256=${signerSha256}`,
    '',
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

export function writeSecret(path, content) {
  writeFileSync(path, content, { flag: 'wx', mode: 0o600 });
  return restrictToOwner(path);
}

export function ensurePrivateDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return restrictToOwner(dir, { directory: true });
}

// ---------------------------------------------------------------- backups

function deriveKey(passphrase, salt, params = scryptParams) {
  return scryptSync(passphrase, salt, 32, {
    ...params,
    maxmem: 256 * 1024 * 1024,
  });
}

/** Encrypts keystores and their passwords with a passphrase (scrypt + AES-256-GCM). */
export function encryptBackup(payload, passphrase, params = scryptParams) {
  if (String(passphrase).length < minPassphraseLength)
    throw new Error(
      `La frase de recuperación necesita al menos ${minPassphraseLength} caracteres.`,
    );
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const header = {
    format: backupFormat,
    version: 1,
    kdf: { name: 'scrypt', ...params, salt: salt.toString('base64') },
    cipher: 'aes-256-gcm',
    iv: iv.toString('base64'),
  };
  const cipher = createCipheriv(
    'aes-256-gcm',
    deriveKey(passphrase, salt, params),
    iv,
  );
  cipher.setAAD(Buffer.from(`${backupFormat}:1`));
  const data = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  return {
    ...header,
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

export function decryptBackup(backup, passphrase) {
  if (
    backup?.format !== backupFormat ||
    backup.version !== 1 ||
    backup.kdf?.name !== 'scrypt'
  )
    throw new Error('El archivo no es una copia de firma de Photos.');
  const { N, r, p, salt } = backup.kdf;
  const decipher = createDecipheriv(
    'aes-256-gcm',
    deriveKey(passphrase, Buffer.from(salt, 'base64'), { N, r, p }),
    Buffer.from(backup.iv, 'base64'),
  );
  decipher.setAAD(Buffer.from(`${backupFormat}:1`));
  decipher.setAuthTag(Buffer.from(backup.tag, 'base64'));
  try {
    const plain = Buffer.concat([
      decipher.update(Buffer.from(backup.data, 'base64')),
      decipher.final(),
    ]);
    return JSON.parse(plain.toString('utf8'));
  } catch {
    throw new Error('Frase de recuperación incorrecta o copia dañada.');
  }
}

/** Backup payload with every given identity. */
export function backupPayload(keystores) {
  return {
    createdAt: new Date().toISOString(),
    keys: keystores.map((key) => {
      if (!key.ready)
        throw new Error(`La firma de ${key.applicationId} está incompleta.`);
      return {
        applicationId: key.applicationId,
        keystore: readFileSync(key.keystoreFile).toString('base64'),
        password: key.keystorePassword,
        alias: key.keyAlias,
        keyPassword:
          key.keyPassword !== key.keystorePassword
            ? key.keyPassword
            : undefined,
        signerSha256: key.signerSha256,
      };
    }),
  };
}

/** Restores the identities of a backup that are missing here; existing ones are never overwritten. */
export function restoreKeys(payload, { env = process.env } = {}) {
  if (!Array.isArray(payload?.keys))
    throw new Error(
      'La copia es de un formato anterior sin applicationId: no se puede restaurar automáticamente.',
    );
  const restored = [];
  const skipped = [];
  for (const key of payload.keys) {
    const paths = keystorePaths(key.applicationId, { env });
    if (existsSync(paths.keystoreFile) || existsSync(paths.configFile)) {
      skipped.push(key.applicationId);
      continue;
    }
    ensurePrivateDir(paths.dir);
    writeSecret(paths.keystoreFile, Buffer.from(key.keystore, 'base64'));
    writeSecret(
      paths.configFile,
      signingEnvText({
        applicationId: key.applicationId,
        password: key.password,
        alias: key.alias ?? defaultKeyAlias,
        signerSha256: key.signerSha256,
      }) +
        (key.keyPassword ? `ANDROID_KEY_PASSWORD='${key.keyPassword}'\n` : ''),
    );
    restored.push(key.applicationId);
  }
  return { restored, skipped };
}

// ---------------------------------------------------------------- keytool

export function signerFromPem(pem) {
  return new X509Certificate(pem).fingerprint256
    .replaceAll(':', '')
    .toLowerCase();
}

/** keytool from JAVA_HOME or PATH, or undefined. */
export function findKeytool(env = process.env) {
  const exe = process.platform === 'win32' ? 'keytool.exe' : 'keytool';
  const candidates = [
    clean(env.JAVA_HOME) && join(env.JAVA_HOME, 'bin', exe),
    exe,
  ].filter(Boolean);
  // keytool -help exit codes vary between JDKs: being able to start it is enough.
  return candidates.find(
    (candidate) =>
      !spawnSync(candidate, ['-help'], { stdio: 'ignore', windowsHide: true })
        .error,
  );
}

/** Runs keytool locally or in the JDK image; the password travels by environment variable name only. */
export function keytool(runner, args, { keystore, password, signal }) {
  const env = { ...process.env, [passwordEnv]: password };
  let command = runner;
  let fullArgs = [...args, '-keystore', keystore];
  if (runner === 'docker') {
    const user =
      typeof process.getuid === 'function'
        ? ['--user', `${process.getuid()}:${process.getgid()}`]
        : [];
    command = 'docker';
    fullArgs = [
      'run',
      '--rm',
      ...user,
      '-e',
      passwordEnv,
      '-v',
      `${dirname(keystore)}:/keys`,
      '-w',
      '/keys',
      dockerJdkImage,
      'keytool',
      ...args,
      '-keystore',
      `/keys/${basename(keystore)}`,
    ];
  }
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, fullArgs, {
      env,
      signal,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolvePromise(stdout);
      else
        reject(
          new Error(
            `keytool falló: ${stderr.replaceAll(password, '***').trim().split('\n').pop()}`,
          ),
        );
    });
  });
}

export async function readSigner(runner, keystore, password, alias) {
  const pem = await keytool(
    runner,
    ['-exportcert', '-rfc', '-alias', alias, '-storepass:env', passwordEnv],
    { keystore, password },
  );
  return signerFromPem(pem);
}

/**
 * Creates the keystore of `applicationId` only when it does not exist (never overwrites).
 * runner: keytool path or 'docker'. Resolves readKeystore(...) plus { created }.
 */
export async function createKeystore(
  applicationId,
  {
    env = process.env,
    runner,
    dname = 'CN=Photos Android, O=Photos',
    signal,
  } = {},
) {
  const current = readKeystore(applicationId, { env });
  if (current.exists) {
    if (!current.ready)
      throw new Error(
        `Falta la contraseña de ${current.applicationId} en ${current.configFile}.`,
      );
    return { ...current, created: false };
  }
  if (existsSync(current.configFile))
    throw new Error(
      `${current.configFile} existe pero falta el almacén: restáuralo desde la copia antes de crear otro (una clave nueva impide actualizar la app instalada).`,
    );
  if (!runner) throw new Error('Indica keytool o docker.');
  ensurePrivateDir(current.dir);
  const password = generatePassword();
  await keytool(
    runner,
    [
      '-genkeypair',
      '-storetype',
      'PKCS12',
      '-alias',
      defaultKeyAlias,
      '-keyalg',
      'RSA',
      '-keysize',
      '4096',
      '-validity',
      '10000',
      '-dname',
      dname,
      '-storepass:env',
      passwordEnv,
      '-keypass:env',
      passwordEnv,
    ],
    { keystore: current.keystoreFile, password, signal },
  );
  restrictToOwner(current.keystoreFile);
  const signerSha256 = await readSigner(
    runner,
    current.keystoreFile,
    password,
    defaultKeyAlias,
  );
  writeSecret(
    current.configFile,
    signingEnvText({
      applicationId: current.applicationId,
      password,
      alias: defaultKeyAlias,
      signerSha256,
    }),
  );
  return { ...readKeystore(applicationId, { env }), created: true };
}

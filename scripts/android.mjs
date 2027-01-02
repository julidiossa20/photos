import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadBuildEnv, prepareSecurityResources } from './android-env.mjs';
import { readKeystore } from './lib/android-keystores.mjs';

const tasks = [
  'assembleDebug',
  'assembleRelease',
  'bundleRelease',
  'testDebugUnitTest',
  'lintDebug',
];
const task = process.argv[2];
const requireSigning = process.argv.includes('--require-signing');
if (!tasks.includes(task))
  throw new Error(`Tarea Gradle inválida. Usa: ${tasks.join(', ')}`);

// Defaults, .android/ config, version from apps/web/package.json and git revision.
// Only signed builds read the key of ANDROID_APP_ID from <signing dir>/keystores (CI passes its own).
const env = loadBuildEnv({ release: requireSigning });
if (requireSigning) {
  env.ANDROID_REQUIRE_SIGNING = 'true';
  if (!env.ANDROID_KEYSTORE_FILE) {
    const key = readKeystore(env.ANDROID_APP_ID, { env });
    if (key.ready) {
      env.ANDROID_KEYSTORE_FILE = key.keystoreFile;
      env.ANDROID_KEYSTORE_PASSWORD = key.keystorePassword;
      env.ANDROID_KEY_ALIAS = key.keyAlias;
      env.ANDROID_KEY_PASSWORD = key.keyPassword;
    }
  }
  const missing = ['ANDROID_KEYSTORE_FILE', 'ANDROID_KEYSTORE_PASSWORD'].filter(
    (name) => !env[name],
  );
  if (missing.length || !existsSync(env.ANDROID_KEYSTORE_FILE)) {
    console.error(
      `No se puede generar un APK firmado: falta ${missing.length ? missing.join(', ') : 'el archivo indicado en ANDROID_KEYSTORE_FILE'}. Ejecuta npm run android:signing -- init --app-id ${env.ANDROID_APP_ID}.`,
    );
    process.exit(1);
  }
}
prepareSecurityResources(env);

const windows = process.platform === 'win32';
const command = windows ? (process.env.ComSpec ?? 'cmd.exe') : './gradlew';
const args = windows ? ['/d', '/c', 'gradlew.bat', task] : [task];
const result = spawnSync(command, args, {
  cwd: fileURLToPath(new URL('../apps/web/android/', import.meta.url)),
  stdio: 'inherit',
  env,
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

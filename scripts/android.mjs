import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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

const localEnv = fileURLToPath(
  new URL('../.env.android.local', import.meta.url),
);
if (existsSync(localEnv)) process.loadEnvFile(localEnv);

const env = { ...process.env };
if (requireSigning) {
  env.ANDROID_REQUIRE_SIGNING = 'true';
  const keystore = env.ANDROID_KEYSTORE_FILE;
  const missing = [
    'ANDROID_KEYSTORE_FILE',
    'ANDROID_KEYSTORE_PASSWORD',
    'ANDROID_KEY_ALIAS',
    'ANDROID_KEY_PASSWORD',
  ].filter((name) => !env[name]);
  if (missing.length || !existsSync(keystore ?? '')) {
    console.error(
      `No se puede generar un APK firmado: falta ${missing.length ? missing.join(', ') : 'el archivo indicado en ANDROID_KEYSTORE_FILE'}.`,
    );
    process.exit(1);
  }
}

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

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const task = process.argv[2];
if (!['assembleDebug', 'bundleRelease'].includes(task))
  throw new Error('Tarea Gradle inválida');

const localEnv = fileURLToPath(
  new URL('../.env.android.local', import.meta.url),
);
if (existsSync(localEnv)) process.loadEnvFile(localEnv);

const windows = process.platform === 'win32';
const command = windows ? (process.env.ComSpec ?? 'cmd.exe') : './gradlew';
const args = windows ? ['/d', '/c', 'gradlew.bat', task] : [task];
const result = spawnSync(command, args, {
  cwd: fileURLToPath(new URL('../apps/web/android/', import.meta.url)),
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

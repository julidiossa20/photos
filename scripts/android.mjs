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

const command = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
const result = spawnSync(command, [task], {
  cwd: fileURLToPath(new URL('../apps/web/android/', import.meta.url)),
  shell: process.platform === 'win32',
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

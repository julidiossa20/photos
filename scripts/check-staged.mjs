import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const snapshot = mkdtempSync(join(tmpdir(), 'photos-staged-'));

try {
  execFileSync(
    'git',
    [
      '-c',
      'core.autocrlf=false',
      '-c',
      'core.eol=lf',
      'checkout-index',
      '--all',
      `--prefix=${snapshot.replaceAll('\\', '/')}/`,
    ],
    { cwd: root, stdio: 'inherit' },
  );

  // Do not reuse the worktree's workspace links, generated packages or lockfile.
  for (const [label, args] of [
    [
      'Instalación de dependencias del índice',
      ['ci', '--prefer-offline', '--no-audit', '--no-fund'],
    ],
    ['Formato', ['run', 'format:check']],
    ['Lint', ['run', 'lint']],
    ['TypeScript', ['run', 'typecheck']],
    ['Pruebas rápidas', ['run', 'test:quick']],
  ]) {
    console.log(`\n${label} de la copia preparada…`);
    // Git for Windows and GUI clients may resolve npm to npm.cmd.
    const result = spawnSync('npm', args, {
      shell: process.platform === 'win32',
      cwd: snapshot,
      stdio: 'inherit',
    });
    if (result.error || result.signal || result.status !== 0) {
      const reason = result.error?.message ?? result.signal ?? result.status;
      throw new Error(`${label} falló (${reason}).`);
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  rmSync(snapshot, { recursive: true, force: true, maxRetries: 3 });
}

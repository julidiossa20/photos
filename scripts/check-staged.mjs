import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const snapshot = mkdtempSync(join(tmpdir(), 'photos-staged-'));

try {
  const windows = process.platform === 'win32';
  const npm = windows
    ? [
        process.env.npm_execpath,
        ...[
          dirname(process.execPath),
          ...(process.env.PATH ?? '').split(delimiter),
        ]
          .filter(Boolean)
          .map((directory) =>
            join(directory, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
          ),
      ].find((candidate) => candidate && existsSync(candidate))
    : undefined;
  if (windows && !npm)
    throw new Error('No se encontró npm junto a Node ni en PATH.');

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
    const result = spawnSync(
      npm ? process.execPath : 'npm',
      npm ? [npm, ...args] : args,
      {
        cwd: snapshot,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
      },
    );
    if (result.error || result.signal || result.status !== 0) {
      process.stdout.write(result.stdout ?? '');
      process.stderr.write(result.stderr ?? '');
      const reason = result.error?.message ?? result.signal ?? result.status;
      throw new Error(`${label} falló (${reason}).`);
    }
    console.log(`${label}: correcto.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  rmSync(snapshot, { recursive: true, force: true, maxRetries: 3 });
}

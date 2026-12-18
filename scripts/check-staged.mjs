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

  function runCheck(label, args, allowWasm = false) {
    const result = spawnSync(
      npm ? process.execPath : 'npm',
      npm ? [npm, ...args] : args,
      { cwd: snapshot, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
    );
    if (result.error || result.signal || result.status !== 0) {
      if (
        windows &&
        allowWasm &&
        /spawnSync [^\r\n]*[\\/]@biomejs[\\/][^\r\n]*[\\/]biome\.exe (?:UNKNOWN|EACCES|EPERM)(?:\r?\n|$)/.test(
          result.stderr ?? '',
        )
      )
        return false;
      process.stdout.write(result.stdout ?? '');
      process.stderr.write(result.stderr ?? '');
      const reason = result.error?.message ?? result.signal ?? result.status;
      throw new Error(`${label} falló (${reason}).`);
    }
    console.log(`${label}: correcto.`);
    return true;
  }

  // Use only the staged source, configuration and lockfile.
  runCheck('Instalación de dependencias del índice', [
    'ci',
    '--prefer-offline',
    '--no-audit',
    '--no-fund',
  ]);
  if (runCheck('Formato', ['run', 'format:check'], true)) {
    runCheck('Lint', ['run', 'lint']);
  } else {
    console.log('Windows impidió iniciar Biome. Se utiliza Biome WebAssembly.');
    runCheck('Formato y lint (Biome WebAssembly)', ['run', 'check:biome-wasm']);
  }
  runCheck('TypeScript', ['run', 'typecheck']);
  runCheck('Pruebas rápidas', ['run', 'test:quick']);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  rmSync(snapshot, { recursive: true, force: true, maxRetries: 3 });
}

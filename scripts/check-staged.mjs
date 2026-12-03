import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const paths = execFileSync(
  'git',
  ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'],
  { cwd: root, encoding: 'utf8' },
)
  .split('\0')
  .filter(Boolean);

if (paths.length > 0) {
  const tempRoot = resolve(tmpdir());
  const snapshot = mkdtempSync(join(tempRoot, 'photos-staged-'));
  try {
    // Biome's --staged selects names from the index but reads the working tree.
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

    const biome = join(
      root,
      'node_modules',
      '@biomejs',
      'biome',
      'bin',
      'biome',
    );
    for (const command of ['format', 'lint']) {
      const result = spawnSync(
        process.execPath,
        [
          biome,
          command,
          '--no-errors-on-unmatched',
          '--error-on-warnings',
          ...paths.map((path) => `./${path}`),
        ],
        { cwd: snapshot, stdio: 'inherit' },
      );
      if (result.error) throw result.error;
      if (result.status !== 0) {
        process.exitCode = result.status ?? 1;
        break;
      }
    }
  } finally {
    if (snapshot.startsWith(`${tempRoot}${sep}photos-staged-`)) {
      rmSync(snapshot, { recursive: true, force: true });
    }
  }
}

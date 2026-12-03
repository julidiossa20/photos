import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync } from 'node:fs';

const existing = spawnSync('git', ['config', '--get', 'core.hooksPath'], {
  encoding: 'utf8',
});
if (existing.error) throw existing.error;
if (existing.status !== 0 && existing.status !== 1)
  throw new Error(
    existing.stderr.trim() || 'No se pudo consultar la configuración de Git.',
  );

const current = existing.stdout.trim();
if (current && current !== '.githooks') {
  throw new Error(
    'Git ya usa otro core.hooksPath. Integra el pre-commit de Photos en esa configuración.',
  );
}

if (process.platform !== 'win32') {
  chmodSync(new URL('../.githooks/pre-commit', import.meta.url), 0o755);
}
execFileSync('git', ['config', '--local', 'core.hooksPath', '.githooks']);
console.log('Hook pre-commit activado en este repositorio.');

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const biome = fileURLToPath(
  new URL('../node_modules/@biomejs/biome/bin/biome', import.meta.url),
);
const args = ['lint', '.', '--diagnostic-level=info', '--max-diagnostics=none'];
const result = spawnSync(
  process.execPath,
  [biome, ...args, '--reporter=json'],
  {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  },
);
if (result.error || result.signal || !result.stdout) {
  console.error(result.error?.message ?? result.signal ?? result.stderr);
  process.exitCode = 1;
} else {
  try {
    const report = JSON.parse(result.stdout);
    if (!Array.isArray(report.diagnostics))
      throw new Error('Informe de Biome inválido.');
    if (result.status !== 0 || report.diagnostics.length > 0) {
      spawnSync(process.execPath, [biome, ...args], { stdio: 'inherit' });
      process.exitCode = 1;
    } else {
      console.log('Lint correcto.');
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

// Builds the four web modules for Android and joins them in one WebView root:
// Photos at "/", and auth, documents and home under their production bases.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAndroidEnv } from './android-env.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = join(root, 'apps', 'web', 'dist-android');
const modules = [
  { workspace: '@photos/web', base: '/', dir: '' },
  { workspace: '@photos/auth-web', base: '/auth/', dir: 'auth' },
  { workspace: '@photos/documents-web', base: '/documents/', dir: 'documents' },
  { workspace: '@photos/home-web', base: '/home/', dir: 'home' },
];

// Exposes VITE_ANDROID_API_ORIGIN (from ANDROID_API_ORIGIN or .android/config.json) to the Vite builds.
const { ANDROID_API_ORIGIN: origin, ANDROID_APP_ID: appId } = loadAndroidEnv();
if (origin) process.env.VITE_ANDROID_API_ORIGIN = origin;
process.env.ANDROID_APP_ID = appId;

function npm(...args) {
  const windows = process.platform === 'win32';
  const result = spawnSync(
    windows ? (process.env.ComSpec ?? 'cmd.exe') : 'npm',
    windows ? ['/d', '/c', 'npm', ...args] : args,
    { cwd: root, stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`Falló: npm ${args.join(' ')} (código ${result.status})`);
}

rmSync(output, { recursive: true, force: true });
npm('run', 'build:packages');
for (const { workspace, dir } of modules) {
  const target = join(output, dir);
  if (dir && existsSync(target))
    throw new Error(`Colisión: el módulo Photos ya contiene /${dir}/`);
  npm(
    'run',
    'build',
    '-w',
    workspace,
    '--',
    '--mode',
    'android',
    '--outDir',
    target,
    '--emptyOutDir',
  );
}

for (const { base, dir } of modules) {
  const html = readFileSync(join(output, dir, 'index.html'), 'utf8');
  const references = [...html.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map(
    (match) => match[1],
  );
  const foreign = references.filter(
    (path) =>
      !path.startsWith(base) ||
      (base === '/' &&
        modules.some((other) => other.dir && path.startsWith(other.base))),
  );
  if (!references.length || foreign.length)
    throw new Error(
      `index.html de ${base} referencia recursos fuera de su base: ${foreign.join(', ')}`,
    );
}
const top = readdirSync(output);
console.log(
  `Paquete Android preparado en apps/web/dist-android (${top.join(', ')}).`,
);

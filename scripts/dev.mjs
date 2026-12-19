import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const compose = [
  'compose',
  '-f',
  'docker-compose.yml',
  '-f',
  'docker-compose.local.yml',
];
if (!existsSync(new URL('../.env', import.meta.url)))
  await import('./configure-local.mjs');
const docker = spawnSync(
  'docker',
  [...compose, 'up', '-d', '--build', '--wait'],
  { stdio: 'inherit' },
);
if (docker.status !== 0) {
  console.error(
    'Photos no pudo arrancar con Docker. Comprueba que Docker Desktop esté abierto y revisa el error anterior.',
  );
  process.exit(docker.status ?? 1);
}
// All Vite dev servers share the same API target so each app works
// independently on its own port (5173–5176) without manual configuration.
const apiEnv = { ...process.env, DEV_API_TARGET: 'http://127.0.0.1:8081' };

const web = spawn(
  process.execPath,
  [process.env.npm_execpath, 'run', 'dev', '-w', '@photos/web'],
  { stdio: 'inherit', env: apiEnv },
);
const watch = spawn(
  'docker',
  [...compose, 'watch', '--no-up', '--prune=false'],
  { stdio: 'inherit' },
);
const frontends = ['documents', 'auth', 'home'].map((name) =>
  spawn(
    process.execPath,
    [process.env.npm_execpath, 'run', 'dev', '-w', `@photos/${name}-web`],
    { stdio: 'inherit', env: apiEnv },
  ),
);
const children = [web, ...frontends, watch];
for (const child of children) {
  child.once('error', (error) => {
    console.error(error.message);
    stop(1);
  });
  child.once('exit', (code) => stop(code ?? 0));
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop(0));

function stop(code) {
  process.exitCode ??= code;
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}

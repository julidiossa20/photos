import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = new URL('../', import.meta.url);
const cwd = fileURLToPath(root);
const publicPort = 5173;
const frontends = [
  { name: 'documents-web', base: '/documents', port: 5174 },
  { name: 'auth-web', base: '/auth', port: 5175 },
  { name: 'home-web', base: '/home', port: 5176 },
];
const compose = [
  'compose',
  '-p',
  'photos-local',
  '-f',
  'docker-compose.yml',
  '-f',
  'docker-compose.local.yml',
];
const workspacePackages = ['shared', 'api-client'];
const servers = [];
const children = [];
let stopping = false;

function docker(args, stdio = 'inherit') {
  const result = spawnSync('docker', [...compose, ...args], {
    cwd,
    stdio,
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(
      'Docker Compose no pudo preparar el entorno de desarrollo.',
    );
  return result.stdout?.trim();
}

async function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null)
      continue;
    if (process.platform === 'win32') {
      // Docker CLI launches Compose as a child process on Windows.
      const { status } = spawnSync(
        'taskkill',
        ['/PID', String(child.pid), '/T', '/F'],
        { stdio: 'ignore', windowsHide: true },
      );
      if (status !== 0) child.kill();
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        child.kill();
      }
    }
  }
  await Promise.allSettled(servers.map((server) => server.close()));
}

function watch(command, args) {
  if (stopping) return;
  const child = spawn(command, args, {
    cwd,
    stdio: 'inherit',
    detached: process.platform !== 'win32',
  });
  children.push(child);
  child.once('error', (error) => {
    console.error(error.message);
    void stop(1);
  });
  child.once('exit', (code) => {
    if (!stopping) {
      console.error(
        `Se detuvo la vigilancia de ${command}. Vuelve a ejecutar npm run dev.`,
      );
      void stop(code || 1);
    }
  });
}

async function serve(name, port, options = {}) {
  if (stopping) return;
  const server = await createServer({
    root: fileURLToPath(new URL(`apps/${name}/`, root)),
    optimizeDeps: {
      include: ['zod'],
      exclude: workspacePackages.map((name) => `@photos/${name}`),
    },
    server: {
      host: '127.0.0.1',
      port,
      strictPort: true,
      ws: { clientPort: publicPort, path: '__vite_hmr' },
      ...options.server,
    },
    plugins: options.plugins,
  });
  servers.push(server);
  if (stopping) {
    await server.close();
    return;
  }
  server.watcher.add(
    workspacePackages.map((name) =>
      fileURLToPath(new URL(`packages/${name}/dist`, root)),
    ),
  );
  await server.listen();
}

const devLinks = {
  name: 'photos-local-links',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      if (!['GET', 'HEAD'].includes(request.method)) return next();
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname === '/profile' || url.pathname === '/library/storage') {
        const destination =
          url.pathname === '/profile'
            ? '/auth/?view=profile&return=photos'
            : '/auth/?view=storage';
        response.writeHead(308, { Location: destination }).end();
        return;
      }
      if (url.pathname === '/library/control') {
        const task = url.searchParams.get('tarea');
        const member = url.searchParams.get('member');
        const params = new URLSearchParams({
          view: task === 'historial' ? 'activity' : 'accounts',
        });
        if (member) params.set('member', member);
        const destination =
          task === 'aportaciones' || task === 'eliminaciones'
            ? `/library/moderation?tarea=${task}`
            : `/auth/?${params}`;
        response.writeHead(302, { Location: destination }).end();
        return;
      }
      const target = frontends.some(({ base }) => base === url.pathname)
        ? `${url.pathname}/`
        : /^\/help(?:\/|$)/.test(url.pathname)
          ? `/auth${url.pathname}`
          : undefined;
      if (!target) return next();
      response.writeHead(308, { Location: target + url.search }).end();
    });
  },
};

for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => void stop(0));

try {
  if (!existsSync(new URL('.env', root))) await import('./configure-local.mjs');
  docker([
    'up',
    '-d',
    '--build',
    '--wait',
    'web',
    'worker',
    'document-renderer',
  ]);
  const backend = docker(['port', 'web', '8080'], 'pipe');
  if (!/^127\.0\.0\.1:\d+$/.test(backend))
    throw new Error('El proxy de Docker debe publicar su puerto en 127.0.0.1.');

  for (const { name, port } of frontends) await serve(name, port);
  await serve('web', publicPort, {
    plugins: [devLinks],
    server: {
      proxy: {
        '/api': { target: `http://${backend}` },
        ...Object.fromEntries(
          frontends.map(({ base, port }) => [
            `^${base}(?:/|\\?|$)`,
            { target: `http://127.0.0.1:${port}`, ws: true },
          ]),
        ),
      },
    },
  });

  watch(process.execPath, [
    fileURLToPath(new URL('node_modules/typescript/bin/tsc', root)),
    '-b',
    ...workspacePackages.map((name) => `packages/${name}`),
    '--watch',
    '--preserveWatchOutput',
  ]);
  watch('docker', [
    ...compose,
    'watch',
    '--no-up',
    '--prune=false',
    'api',
    'worker',
    'document-renderer',
  ]);
  if (!stopping) console.log(`Photos en http://localhost:${publicPort}/auth/`);
} catch (error) {
  console.error(error.message);
  await stop(1);
}

#!/usr/bin/env node
// Build computer for "Generar y publicar APK": pairs with one or more Photos instances, waits
// for their jobs and builds, signs and uploads the APK of the approved revision. The server only
// sends data (identity, revision, versionCode); the commands and the repository are fixed here.
//
//   npm run android:builder -- pair https://photos.example.com ABCD-EFGH [--name "Portátil"] [--ca ca.pem]
//   npm run android:builder -- run [--accept-sdk-licenses]    # waits for jobs (Ctrl+C to stop)
//   npm run android:builder -- once [--accept-sdk-licenses]   # handles pending jobs and exits
//   npm run android:builder -- status
//   npm run android:builder -- unpair [https://photos.example.com]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  inspectCaPem,
  readDomainConfig,
  restrictToOwner,
  runMain,
  signingDir,
} from './android-env.mjs';
import { builderClient, ServerError } from './lib/android-builder/client.mjs';
import {
  addInstance,
  builderConfigPath,
  findInstance,
  instanceUrl,
  readBuilderConfig,
  writeBuilderConfig,
} from './lib/android-builder/config.mjs';
import {
  BuilderError,
  checkBuildConfig,
  githubClient,
  parseArgs,
  resolveRevision,
  restoreSigningMessage,
  safeError,
  serverStageFor,
  serverStages,
  signingAction,
  signingCreatedNotice,
} from './lib/android-builder/pipeline.mjs';
import {
  createKeystore,
  findKeytool,
  readKeystore,
} from './lib/android-keystores.mjs';
import { buildSignedRelease, LogTail } from './lib/android-release.mjs';

const pollMs = 15_000;
const usage = `Uso: npm run android:builder -- <orden>
  pair <https://photos…> <CÓDIGO> [--name NOMBRE] [--ca ca.pem]
  run [--accept-sdk-licenses]     espera trabajos de todas las instancias
  once [--accept-sdk-licenses]    atiende los trabajos pendientes y termina
  status                          instancias emparejadas y su estado
  unpair [https://photos…]        revoca este equipo en la instancia`;

const say = (text) =>
  console.log(`[${new Date().toLocaleTimeString()}] ${text}`);

/** Runs a command without a shell; never blocks the event loop (heartbeats keep flowing). */
function exec(command, args, { cwd, signal } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      signal,
      windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolve(output)
        : reject(
            new Error(
              `${command} ${args[0]} terminó con el código ${code}: ${output.trim().split('\n').slice(-3).join(' ')}`,
            ),
          ),
    );
  });
}

/** Detached worktree of `revision` from a local bare cache; the user's checkout is never used. */
async function checkout(repository, revision, workDir, signal) {
  const cache = join(signingDir(), 'builder', 'repo.git');
  if (!existsSync(join(cache, 'HEAD'))) {
    mkdirSync(cache, { recursive: true });
    await exec('git', ['init', '--bare', '--quiet', cache], { signal });
  }
  await exec(
    'git',
    [
      '-C',
      cache,
      'fetch',
      '--quiet',
      '--no-tags',
      '--depth=1',
      `https://github.com/${repository}.git`,
      revision,
    ],
    { signal },
  );
  await exec(
    'git',
    ['-C', cache, 'worktree', 'add', '--detach', '--force', workDir, revision],
    { signal },
  );
  return async () => {
    await exec('git', [
      '-C',
      cache,
      'worktree',
      'remove',
      '--force',
      workDir,
    ]).catch(() => {});
    rmSync(workDir, { recursive: true, force: true });
    await exec('git', ['-C', cache, 'worktree', 'prune']).catch(() => {});
  };
}

async function processJob(instance, jobId, options) {
  const client = builderClient(instance);
  const controller = new AbortController();
  const stopListener = () =>
    controller.abort(new Error('Se detuvo el equipo de compilación.'));
  options.stop.addEventListener('abort', stopListener);
  const tail = new LogTail();
  const secrets = [instance.token, process.env.GITHUB_TOKEN];
  const log = (line) => tail.push(safeError(line, secrets));
  let stage = 'deployment';
  let closed = false;
  let pending = Promise.resolve();
  const report = (value) => {
    stage = value.stage;
    pending = pending
      .then(() => client.progress(jobId, value))
      .catch((error) => {
        if (error instanceof ServerError && error.status === 409) {
          closed = true;
          controller.abort(new Error(error.message));
        }
      });
    return pending;
  };
  // Independent timer: the other paired instances stay online (without
  // claiming work) while this job builds.
  const others = (options.instances ?? []).filter(
    (x) => x.url !== instance.url,
  );
  const beat = setInterval(async () => {
    for (const other of others)
      builderClient(other)
        .heartbeat(undefined, { busy: true })
        .catch(() => {});
    try {
      const { activeJobStatus } = await client.heartbeat(jobId);
      if (!['claimed', 'running'].includes(activeJobStatus)) {
        closed = true;
        controller.abort(new Error('El trabajo se canceló en Photos.'));
      }
    } catch {
      // The stale timeout on the server covers a lost connection.
    }
  }, pollMs);
  const workDir = join(signingDir(), 'builder', 'work', jobId);
  let cleanup = async () => rmSync(workDir, { recursive: true, force: true });
  const { signal } = controller;
  try {
    say(`${instance.url}: trabajo ${jobId}`);
    await report({
      stage: 'deployment',
      message: 'Leyendo la configuración del despliegue',
    });
    const config = checkBuildConfig(await client.buildConfig(jobId), instance);
    let notice;
    const action = signingAction(
      readKeystore(config.applicationId),
      config.expectedSignerSha256,
    );
    if (action === 'restore')
      throw new BuilderError(
        'sign',
        restoreSigningMessage(config.applicationId),
      );
    if (action === 'create') {
      await report({
        stage: 'deployment',
        message: `Creando la firma de ${config.applicationId}`,
      });
      await createKeystore(config.applicationId, {
        runner: findKeytool() ?? 'docker',
        signal,
      });
      notice = signingCreatedNotice;
      log(notice);
      say(`${instance.url}: ${notice}`);
      await report({ stage: 'deployment', notice, message: notice });
    }

    await report({
      stage: 'source',
      message: 'Comprobando la revisión aprobada',
    });
    const github = githubClient({
      repository: options.repository,
      token: process.env.GITHUB_TOKEN,
    });
    const source = await resolveRevision(github, config);
    if (!source.deployed)
      log(
        `La instancia no informa de su revisión: se usa el último commit aprobado de ${source.branch}.`,
      );
    await report({
      stage: 'source',
      revision: source.revision,
      message: `Descargando ${source.revision.slice(0, 12)} de ${source.branch}`,
    });
    rmSync(workDir, { recursive: true, force: true });
    mkdirSync(join(workDir, 'out'), { recursive: true });
    restrictToOwner(workDir, { directory: true });
    const sourceDir = join(workDir, 'src');
    const removeWorktree = await checkout(
      options.repository,
      source.revision,
      sourceDir,
      signal,
    );
    cleanup = async () => {
      await removeWorktree();
      rmSync(workDir, { recursive: true, force: true });
    };
    const versionName = JSON.parse(
      readFileSync(join(sourceDir, 'apps', 'web', 'package.json'), 'utf8'),
    ).version;

    await report({ stage: 'web', versionName, message: 'Compilando la web' });
    const built = await buildSignedRelease({
      sourceDir,
      outDir: join(workDir, 'out', 'release'),
      signal,
      acceptSdkLicenses: options.acceptSdkLicenses,
      buildConfig: {
        applicationId: config.applicationId,
        displayName: config.displayName,
        origin: config.origin,
        caPem: config.caPem,
        versionCode: config.versionCode,
        versionName,
        revision: source.revision,
      },
      onProgress: (progress) =>
        report({
          stage: serverStageFor(progress.stage),
          percent: progress.percent ?? null,
          ...(progress.message && { message: progress.message.slice(0, 300) }),
        }),
      onLog: log,
    });
    await pending;
    if (
      config.expectedSignerSha256 &&
      built.signerSha256 &&
      built.signerSha256.toLowerCase() !==
        config.expectedSignerSha256.toLowerCase()
    )
      throw new BuilderError(
        'sign',
        `La clave local de ${config.applicationId} no es la de las versiones publicadas. Usa la clave original; Android no actualizará la app con otra.`,
      );

    await report({ stage: 'upload', percent: 0, message: 'Subiendo el APK' });
    let lastPercent = 0;
    const response = await client.result(
      jobId,
      { apk: built.paths.apk, manifest: built.paths.manifest },
      {
        signal,
        onPercent: (percent) => {
          if (percent - lastPercent < 10 || percent >= 100) return;
          lastPercent = percent;
          report({ stage: 'upload', percent });
        },
      },
    );
    closed = true;
    say(
      `${instance.url}: publicada ${response?.manifest?.versionName ?? versionName} (${response?.manifest?.versionCode ?? config.versionCode}).${notice ? ` ${notice}` : ''}`,
    );
  } catch (error) {
    const failedStage = serverStages.includes(error?.stage)
      ? error.stage
      : stage;
    const reason = signal.aborted ? signal.reason : error;
    const message = safeError(reason, secrets);
    log(`Error en ${failedStage}: ${message}`);
    if (error?.logTail)
      for (const line of String(error.logTail).split('\n')) log(line);
    say(`${instance.url}: ${message}`);
    // A result rejected by the server (422) already closed the job.
    if (!closed && !(error instanceof ServerError && error.status === 422))
      await client
        .fail(jobId, { stage: failedStage, error: message })
        .catch(() => {});
  } finally {
    clearInterval(beat);
    options.stop.removeEventListener('abort', stopListener);
    await pending;
    await client.log(jobId, tail.text() || '(sin registro)').catch(() => {});
    await cleanup().catch(() => {});
  }
}

async function poll(options, { once }) {
  const failures = new Map();
  while (!options.stop.aborted) {
    const config = readBuilderConfig();
    if (!config.instances.length)
      throw new Error(
        'Empareja antes el equipo: npm run android:builder -- pair <url> <código>',
      );
    let worked = false;
    for (const instance of config.instances) {
      if (options.stop.aborted) break;
      try {
        const { job } = await builderClient(instance).heartbeat();
        failures.delete(instance.url);
        if (job) {
          worked = true;
          await processJob(instance, job.jobId, {
            ...options,
            repository: config.repository,
            instances: config.instances,
          });
        }
      } catch (error) {
        const message = safeError(error, [instance.token]);
        if (failures.get(instance.url) !== message)
          say(`${instance.url}: ${message}`);
        failures.set(instance.url, message);
      }
    }
    if (once && !worked) return;
    if (!worked)
      await sleep(pollMs, undefined, { signal: options.stop }).catch(() => {});
  }
}

async function pair({ positionals, flags }) {
  const [rawUrl, code] = positionals;
  if (!rawUrl || !code) throw new Error(usage);
  const url = instanceUrl(rawUrl);
  let caPem;
  if (flags.ca) caPem = inspectCaPem(readFileSync(flags.ca, 'utf8')).pem;
  else {
    const domain = readDomainConfig();
    if (domain?.caPem && domain.apiOrigin === url) caPem = domain.caPem;
  }
  const name = String(flags.name ?? hostname()).slice(0, 80);
  const credentials = await builderClient({ url, caPem }).pair(code, name);
  const path = builderConfigPath();
  const { config, warning } = addInstance(readBuilderConfig(path), {
    url,
    name,
    runnerId: credentials.runnerId,
    token: credentials.token,
    instanceId: credentials.instanceId,
    applicationId: credentials.applicationId,
    ...(caPem && { caPem }),
  });
  writeBuilderConfig(config, path);
  if (warning) say(warning);
  say(
    `Emparejado con ${url} (${credentials.applicationId}). Configuración: ${path}`,
  );
  say(
    `La primera compilación crea su firma si aún no existe; después haz la copia de recuperación: npm run android:signing -- backup`,
  );
}

async function status() {
  const path = builderConfigPath();
  const config = readBuilderConfig(path);
  console.log(`Configuración: ${path}\nRepositorio: ${config.repository}`);
  if (!config.instances.length) console.log('Sin instancias emparejadas.');
  for (const instance of config.instances) {
    let state;
    try {
      const me = await builderClient(instance).me();
      state = me.job
        ? `trabajo ${me.job.status} (${me.job.stage ?? 'en cola'})`
        : 'sin trabajos';
    } catch (error) {
      state = `no disponible: ${safeError(error, [instance.token])}`;
    }
    console.log(`- ${instance.url} · ${instance.applicationId} · ${state}`);
  }
}

async function unpair({ positionals }) {
  const path = builderConfigPath();
  const config = readBuilderConfig(path);
  const instance = findInstance(config, positionals[0]);
  try {
    await builderClient(instance).unpair();
  } catch (error) {
    if (!(error instanceof ServerError && error.status === 401))
      say(
        `No se pudo revocar en el servidor (${safeError(error, [instance.token])}); revócalo desde Photos.`,
      );
  }
  writeBuilderConfig(
    {
      ...config,
      instances: config.instances.filter((item) => item !== instance),
    },
    path,
  );
  say(`Desemparejado de ${instance.url}.`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2), ['accept-sdk-licenses']);
  const stop = new AbortController();
  for (const event of ['SIGINT', 'SIGTERM'])
    process.once(event, () => {
      say('Deteniendo…');
      stop.abort();
    });
  const options = {
    stop: stop.signal,
    acceptSdkLicenses:
      args.flags['accept-sdk-licenses'] === true ||
      process.env.ANDROID_ACCEPT_SDK_LICENSES === 'yes',
  };
  switch (args.command) {
    case 'pair':
      return pair(args);
    case 'run':
      say('Esperando trabajos (Ctrl+C para detener).');
      return poll(options, { once: false });
    case 'once':
      return poll(options, { once: true });
    case 'status':
      return status();
    case 'unpair':
      return unpair(args);
    default:
      console.log(usage);
      if (args.command && args.command !== 'help') process.exitCode = 1;
  }
}

runMain(import.meta.url, main);

// Pure pieces of the build computer helper (scripts/android-builder.mjs): revision approval
// through the GitHub API, stage mapping, build-config checks and error messages. No side
// effects besides the injected `fetch`, so it is testable without network or Docker.

export const helperVersion = '1.0.0';
/** Repository the helper builds from. Fixed locally: the server never chooses the code. */
export const defaultRepository = 'julidiossa20/photos';
/** Workflows that must have succeeded for a revision to be built. */
export const requiredWorkflows = Object.freeze(['.github/workflows/ci.yml']);
export const serverStages = Object.freeze([
  'deployment',
  'source',
  'web',
  'capacitor',
  'gradle',
  'sign',
  'upload',
  'publish',
]);

/** Server stage for a buildSignedRelease stage (same names; anything unknown is Gradle). */
export function serverStageFor(releaseStage) {
  return ['web', 'capacitor', 'gradle', 'sign'].includes(releaseStage)
    ? releaseStage
    : 'gradle';
}

export class BuilderError extends Error {
  constructor(stage, message, { cause } = {}) {
    super(message, { cause });
    this.name = 'BuilderError';
    this.stage = stage;
  }
}

const workflowPath = (path) => String(path ?? '').replace(/@.*$/, '');

/**
 * Verdict of the required workflows for one commit from GitHub `actions/runs?head_sha=` results:
 * the latest run (by number and attempt) of each workflow decides.
 * 'success' | 'failure' | 'pending' | 'missing'.
 */
export function ciVerdict(runs, required = requiredWorkflows) {
  let verdict = 'success';
  for (const path of required) {
    const latest = (runs ?? [])
      .filter((run) => workflowPath(run.path) === path)
      .sort(
        (a, b) =>
          (b.run_number ?? 0) - (a.run_number ?? 0) ||
          (b.run_attempt ?? 0) - (a.run_attempt ?? 0),
      )[0];
    if (!latest) return 'missing';
    if (latest.status !== 'completed') verdict = 'pending';
    else if (latest.conclusion !== 'success') return 'failure';
  }
  return verdict;
}

/** Minimal read-only GitHub REST client. `token` is optional and never logged. */
export function githubClient({
  repository = defaultRepository,
  token,
  fetch = globalThis.fetch,
  apiUrl = 'https://api.github.com',
} = {}) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository))
    throw new Error(`Repositorio no válido: ${repository}`);
  async function get(path) {
    let response;
    try {
      response = await fetch(`${apiUrl}/repos/${repository}${path}`, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `photos-android-builder/${helperVersion}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(token && { Authorization: `Bearer ${token}` }),
        },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      throw new BuilderError('source', 'No se pudo consultar GitHub.', {
        cause: error,
      });
    }
    if (
      (response.status === 403 || response.status === 429) &&
      response.headers.get('x-ratelimit-remaining') === '0'
    )
      throw new BuilderError(
        'source',
        'GitHub limitó las consultas sin autenticar. Espera o define GITHUB_TOKEN (solo lectura) en este equipo.',
      );
    if (response.status === 404) return undefined;
    if (!response.ok)
      throw new BuilderError(
        'source',
        `GitHub respondió ${response.status} al consultar el repositorio.`,
      );
    return response.json();
  }
  return {
    repository,
    async defaultBranch() {
      const repo = await get('');
      if (!repo?.default_branch)
        throw new BuilderError(
          'source',
          `No se encontró el repositorio ${repository}.`,
        );
      return repo.default_branch;
    },
    async commits(branch, perPage = 20) {
      return (
        (await get(
          `/commits?sha=${encodeURIComponent(branch)}&per_page=${perPage}`,
        )) ?? []
      );
    },
    async runs(sha) {
      return (
        (await get(`/actions/runs?head_sha=${sha}&per_page=100`))
          ?.workflow_runs ?? []
      );
    },
    /** Whether `sha` is part of the history of `branch`. */
    async contains(branch, sha) {
      const comparison = await get(
        `/compare/${sha}...${encodeURIComponent(branch)}`,
      );
      return ['ahead', 'identical'].includes(comparison?.status);
    },
  };
}

const ciMessages = {
  failure: 'falló la comprobación de calidad (CI)',
  pending: 'la comprobación de calidad (CI) aún no ha terminado',
  missing: 'no tiene comprobación de calidad (CI)',
};

/**
 * Revision to build: the deployed one when known (must belong to the branch and have CI green),
 * otherwise the latest commit of the branch whose CI succeeded.
 */
export async function resolveRevision(github, { branch, revision }) {
  const target = branch ?? (await github.defaultBranch());
  if (revision) {
    if (!(await github.contains(target, revision)))
      throw new BuilderError(
        'source',
        `La revisión desplegada ${revision.slice(0, 12)} no pertenece a la rama ${target} de ${github.repository}.`,
      );
    const verdict = ciVerdict(await github.runs(revision));
    if (verdict !== 'success')
      throw new BuilderError(
        'source',
        `No se compila la revisión desplegada ${revision.slice(0, 12)}: ${ciMessages[verdict]}.`,
      );
    return { branch: target, revision, deployed: true };
  }
  for (const commit of await github.commits(target)) {
    const sha = String(commit?.sha ?? '').toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(sha)) continue;
    if (ciVerdict(await github.runs(sha)) === 'success')
      return { branch: target, revision: sha, deployed: false };
  }
  throw new BuilderError(
    'source',
    `Ningún commit reciente de ${target} tiene la comprobación de calidad (CI) superada.`,
  );
}

/** Rejects a build-config that does not belong to the paired instance. */
export function checkBuildConfig(config, instance) {
  let origin;
  try {
    origin = new URL(config?.origin ?? '');
  } catch {
    throw new BuilderError('deployment', 'El servidor no indicó su origen.');
  }
  if (origin.protocol !== 'https:' || origin.origin !== config.origin)
    throw new BuilderError(
      'deployment',
      'El origen del servidor debe ser https://dominio sin ruta.',
    );
  if (origin.origin !== new URL(instance.url).origin)
    throw new BuilderError(
      'deployment',
      `El servidor pidió compilar para ${origin.origin}, pero este equipo está emparejado con ${new URL(instance.url).origin}.`,
    );
  if (
    config.instanceId !== instance.instanceId ||
    config.applicationId !== instance.applicationId
  )
    throw new BuilderError(
      'deployment',
      `La identidad Android de ${instance.url} cambió (${config.applicationId}). Por seguridad no se firma con otra clave; vuelve a emparejar el equipo si el cambio es intencionado.`,
    );
  if (!Number.isSafeInteger(config.versionCode) || config.versionCode < 1)
    throw new BuilderError(
      'deployment',
      'El servidor no asignó un versionCode válido.',
    );
  return config;
}

/**
 * What to do with the local signing key of a job: 'create' it only for an identity that never
 * published (no expected signer) and has no key; 'use' it when it matches; otherwise 'restore'.
 * keystore: readKeystore(...) of scripts/lib/android-keystores.mjs.
 */
export function signingAction(keystore, expectedSignerSha256) {
  if (!expectedSignerSha256) {
    if (!keystore.exists) return 'create';
    return keystore.ready ? 'use' : 'restore';
  }
  return keystore.ready &&
    keystore.signerSha256?.toLowerCase() === expectedSignerSha256.toLowerCase()
    ? 'use'
    : 'restore';
}

export const signingCreatedNotice =
  'Firma creada — haz una copia de recuperación (npm run android:signing -- backup).';

export function restoreSigningMessage(applicationId) {
  return `Restaura la firma de ${applicationId} desde tu copia de recuperación (npm run android:signing -- restore --input <copia>). Android no actualiza la app con otra firma.`;
}

/** One-line error for the server: no stack traces, secrets removed, bounded. */
export function safeError(error, secrets = []) {
  let text = String(
    error instanceof Error ? error.message : (error ?? 'Error desconocido'),
  )
    .replace(/\s+/g, ' ')
    .trim();
  for (const secret of secrets)
    if (secret && String(secret).length >= 4)
      text = text.replaceAll(String(secret), '***');
  text = text
    .replace(/pbr_[A-Za-z0-9_-]{10,}/g, 'pbr_***')
    .replace(/\b(gh[pousr]_|github_pat_)[A-Za-z0-9_]{10,}/g, '$1***');
  return (text || 'Error desconocido').slice(0, 900);
}

/** Parses `[command] [positionals] --flag value --switch`. */
export function parseArgs(argv, switches = []) {
  const positionals = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const [name, inline] = arg.slice(2).split(/=(.*)/s);
    if (switches.includes(name)) flags[name] = true;
    else if (inline !== undefined) flags[name] = inline;
    else if (index + 1 < argv.length) flags[name] = argv[++index];
    else throw new Error(`Falta el valor de --${name}.`);
  }
  return { command: positionals.shift(), positionals, flags };
}

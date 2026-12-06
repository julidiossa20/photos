import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

const intentPath = '.github/release-intent.json';
const semver = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

export function releaseCandidate({ changed, tree, approval, read }) {
  if (!changed) return { reason: 'Sin preparación nueva en este commit.' };
  if (!approval)
    return { reason: 'Sin autorización de publicación configurada.' };
  if (!/^v\d+\.\d+\.\d+:[a-f0-9]{40}$/.test(approval))
    throw new Error(
      'PHOTOS_APPROVED_RELEASE debe contener versión y árbol Git.',
    );
  if (!approval.endsWith(`:${tree}`))
    return {
      reason: 'El árbol integrado no coincide con el árbol autorizado.',
    };

  const { phase, version } = JSON.parse(read(intentPath));
  const parts = typeof version === 'string' && semver.exec(version);
  if (!parts || typeof phase !== 'string' || !/^\d{2}$/.test(phase))
    throw new Error(
      'La preparación requiere una fase de dos dígitos y una versión SemVer X.Y.Z.',
    );
  const tag = `v${version}`;
  if (approval !== `${tag}:${tree}`)
    throw new Error('La versión preparada difiere de la autorización.');

  const plan = read('docs/evolution/master-plan.md');
  const rows = [
    ...plan.matchAll(/^\s*- \[[ x]\] \*\*Fase (\d{2}) — v([0-9.]+) — /gm),
  ];
  const planned = rows.filter(([, number]) => number === phase);
  const target = planned.length === 1 && semver.exec(planned[0][2]);
  if (
    !target ||
    target[1] !== parts[1] ||
    target[2] !== parts[2] ||
    BigInt(parts[3]) < BigInt(target[3])
  )
    throw new Error(
      'La versión debe corresponder al objetivo de la fase o a un PATCH de esa serie.',
    );

  const root = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  if (
    root.version !== version ||
    lock.version !== version ||
    lock.packages?.['']?.version !== version
  )
    throw new Error(
      'La versión raíz debe coincidir en el manifiesto y en el lockfile.',
    );
  if (!Array.isArray(root.workspaces) || root.workspaces.length === 0)
    throw new Error('El manifiesto raíz debe declarar los workspaces.');
  for (const workspace of root.workspaces) {
    if (
      typeof workspace !== 'string' ||
      !/^(?:apps|packages)\/[a-z][a-z0-9-]*$/.test(workspace)
    )
      throw new Error('Ruta de workspace no válida.');
    const manifest = JSON.parse(read(`${workspace}/package.json`));
    const locked = lock.packages[workspace];
    if (
      typeof manifest.version !== 'string' ||
      manifest.version !== locked?.version ||
      manifest.name !== locked?.name
    )
      throw new Error(`El manifiesto y el lockfile difieren en ${workspace}.`);
  }
  const changelog = read('CHANGELOG.md');
  if (
    !changelog
      .split(/\r?\n/)
      .some((line) => line.startsWith(`## [${version}](`))
  )
    throw new Error('Falta el encabezado de la versión en CHANGELOG.md.');
  return { tag };
}

if (import.meta.main) {
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  if (git('rev-parse', 'HEAD') !== process.env.GITHUB_SHA)
    throw new Error('El checkout difiere del SHA validado por CI.');
  const candidate = releaseCandidate({
    changed:
      Boolean(git('diff', '--name-only', 'HEAD^1', 'HEAD', '--', intentPath)) &&
      Boolean(git('ls-files', '--', intentPath)),
    tree: git('rev-parse', 'HEAD^{tree}'),
    approval: process.env.PHOTOS_APPROVED_RELEASE,
    read: (path) => readFileSync(path, 'utf8'),
  });
  if (candidate.tag)
    appendFileSync(process.env.GITHUB_OUTPUT, `tag=${candidate.tag}\n`);
  else console.log(candidate.reason);
}

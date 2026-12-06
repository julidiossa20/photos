import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { releaseCandidate } from './release-candidate.mjs';

const tree = 'a'.repeat(40);
const approval = `v0.3.0:${tree}`;

function candidate({
  version = '0.3.0',
  phase = '02',
  lockVersion = version,
  workspaceVersion = '0.1.0',
  hasNotes = true,
  ...options
} = {}) {
  const files = {
    '.github/release-intent.json': JSON.stringify({ phase, version }),
    'docs/evolution/master-plan.md':
      '- [ ] **Fase 02 — v0.3.0 — Carpetas virtuales y álbumes.**',
    'package.json': JSON.stringify({ version, workspaces: ['apps/web'] }),
    'package-lock.json': JSON.stringify({
      version: lockVersion,
      packages: {
        '': { version: lockVersion },
        'apps/web': { version: workspaceVersion, name: '@photos/web' },
      },
    }),
    'apps/web/package.json': JSON.stringify({
      version: '0.1.0',
      name: '@photos/web',
    }),
    'CHANGELOG.md': hasNotes
      ? `## [${version}](https://example.test/)`
      : '## Unreleased',
  };
  return releaseCandidate({
    changed: true,
    tree,
    approval,
    read: (path) => files[path],
    ...options,
  });
}

describe('Preparación autorizada', () => {
  it('reconoce una fase autorizada y correcciones PATCH de su serie', () => {
    expect(candidate()).toEqual({ tag: 'v0.3.0' });
    expect(candidate({ version: '0.3.1', approval: `v0.3.1:${tree}` })).toEqual(
      { tag: 'v0.3.1' },
    );
  });

  it('omite actividad ordinaria, preparaciones sin aprobación y árboles distintos', () => {
    const read = () => {
      throw new Error('No debe leer archivos');
    };
    expect(candidate({ changed: false, read }).tag).toBeUndefined();
    expect(candidate({ approval: '', read }).tag).toBeUndefined();
    expect(
      candidate({ approval: `v0.3.0:${'b'.repeat(40)}`, read }).tag,
    ).toBeUndefined();
  });

  it.each([
    [{ phase: '03' }, /objetivo de la fase/],
    [{ version: '0.4.0', approval: `v0.4.0:${tree}` }, /objetivo de la fase/],
    [{ version: '00.3.0' }, /SemVer/],
    [{ approval: `v0.3.1:${tree}` }, /difiere de la autorización/],
    [{ lockVersion: '0.2.0' }, /versión raíz/],
    [{ workspaceVersion: '0.2.0' }, /difieren en apps/],
    [{ hasNotes: false }, /CHANGELOG/],
  ])('rechaza la preparación incoherente %j', (input, message) => {
    expect(() => candidate(input)).toThrow(message);
  });
});

const hasGit = spawnSync('git', ['--version']).status === 0;

it.runIf(hasGit)(
  'crea un tag anotado, tolera un reintento concurrente y respeta un tag conflictivo en un remoto local',
  async () => {
    const temporary = resolve(tmpdir());
    const directory = mkdtempSync(join(temporary, 'photos-release-test-'));
    const remote = join(directory, 'remote.git');
    const source = join(directory, 'source');
    const config = join(directory, 'gitconfig');
    mkdirSync(source);
    const git = (...args) =>
      execFileSync('git', args, { cwd: source, encoding: 'utf8' }).trim();
    const bash =
      process.platform === 'win32'
        ? resolve(git('--exec-path'), '../../../bin/bash.exe')
        : 'bash';
    const workflow = readFileSync(
      new URL('../.github/workflows/ci.yml', import.meta.url),
      'utf8',
    );
    const script = workflow
      .split('  release_tag:')[1]
      .split('        run: |')[1]
      .replace(/^ {10}/gm, '');
    const exec = promisify(execFile);
    try {
      git('init', '--bare', remote);
      git('init', '-b', 'main');
      git('config', 'user.name', 'Photos Test');
      git('config', 'user.email', 'test@example.test');
      git('commit', '--allow-empty', '-m', 'Synthetic prior commit');
      const previous = git('rev-parse', 'HEAD');
      git('commit', '--allow-empty', '-m', 'Synthetic integrated commit');
      const sha = git('rev-parse', 'HEAD');
      const approvedTree = git('rev-parse', 'HEAD^{tree}');
      git('push', '../remote.git', 'main');
      const repository = 'fixture/photos';
      git(
        'config',
        '--file',
        config,
        `url.${pathToFileURL(remote).href}.insteadOf`,
        `https://github.com/${repository}.git`,
      );
      const run = (tag, target = sha, authorized = `${tag}:${approvedTree}`) =>
        exec(bash, ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
          cwd: mkdtempSync(join(directory, 'job-')),
          env: {
            ...process.env,
            GIT_CONFIG_GLOBAL: config,
            GIT_CONFIG_NOSYSTEM: '1',
            GITHUB_REPOSITORY: repository,
            GH_TOKEN: 'synthetic-only',
            TAG: tag,
            SHA: target,
            APPROVAL: authorized,
          },
        });

      await expect(run('v0.3.1', sha, '')).rejects.toThrow();
      expect(git('--git-dir', remote, 'tag', '--list')).toBe('');
      await Promise.all([run('v0.3.0'), run('v0.3.0')]);
      expect(
        git('--git-dir', remote, 'cat-file', '-t', 'refs/tags/v0.3.0'),
      ).toBe('tag');
      expect(git('--git-dir', remote, 'rev-parse', 'refs/tags/v0.3.0^{}')).toBe(
        sha,
      );

      git('tag', 'v0.3.2', previous);
      git('push', '../remote.git', 'refs/tags/v0.3.2');
      await expect(run('v0.3.2')).rejects.toThrow(/Destino remoto/);
      expect(git('--git-dir', remote, 'rev-parse', 'refs/tags/v0.3.2^{}')).toBe(
        previous,
      );
    } finally {
      if (dirname(resolve(directory)) === temporary)
        rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
    }
  },
  25_000,
);

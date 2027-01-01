import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { listTakeoutInbox } from '../src/modules/imports/inbox.js';
import { ignoredFolderEntry } from '../src/modules/imports/takeout-input.js';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'photos-inbox-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it('omite las carpetas y archivos que crean los sistemas operativos', () => {
  for (const name of [
    '.Trashes',
    'System Volume Information',
    '$RECYCLE.BIN',
    'lost+found',
    'Thumbs.db',
    'desktop.ini',
  ])
    expect(ignoredFolderEntry(name)).toBe(true);
  expect(ignoredFolderEntry('Fotos 2019')).toBe(false);
});

it('ofrece carpetas y ZIP de la bandeja sin entradas de sistema', async () => {
  await mkdir(join(root, 'Vacaciones'));
  await mkdir(join(root, 'System Volume Information'));
  await mkdir(join(root, '.oculta'));
  await writeFile(join(root, 'takeout-001.zip'), '');
  await writeFile(join(root, 'notas.txt'), '');
  const sources = await listTakeoutInbox(root);
  expect(sources.map(({ name, kind, disk }) => ({ name, kind, disk }))).toEqual(
    [
      { name: 'takeout-001.zip', kind: 'zip', disk: undefined },
      { name: 'Vacaciones', kind: 'folder', disk: undefined },
    ],
  );
});

it('devuelve una bandeja vacía cuando la carpeta no existe', async () => {
  await expect(listTakeoutInbox(join(root, 'sin-crear'))).resolves.toEqual([]);
});

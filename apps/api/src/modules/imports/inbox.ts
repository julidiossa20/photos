import { createHash } from 'node:crypto';
import { lstat, opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { HttpError } from '../../common/errors.js';
import { hasCode } from '../storage/errors.js';
import { inspectDirectory } from '../storage/volume.js';
import { ignoredFolderEntry } from './takeout-input.js';

type InboxSource = {
  id: string;
  name: string;
  kind: 'folder' | 'zip';
  disk?: boolean;
};

const sourceLimit = 128;

function tooMany() {
  return new HttpError(
    422,
    'TAKEOUT_TOO_MANY_PARTS',
    'Deja un máximo de 128 carpetas o ZIP en la bandeja.',
  );
}

const sourceId = (name: string) =>
  createHash('sha256').update(name).digest('hex');

async function visibleEntries(directory: string) {
  const entries: { name: string; folder: boolean }[] = [];
  for await (const entry of await opendir(directory)) {
    if (ignoredFolderEntry(entry.name)) continue;
    const folder = entry.isDirectory();
    if (!folder && !(entry.isFile() && /\.zip$/i.test(entry.name))) continue;
    entries.push({ name: entry.name, folder });
  }
  return entries;
}

// Disks mounted by the host appear as folders on another device. Their first
// level is offered separately so a large disk can be imported in parts.
export async function listTakeoutInbox(root: string) {
  const device = await inspectDirectory(root)
    .then(() => lstat(root))
    .then((info) => info.dev)
    .catch((error: unknown) => {
      if (hasCode(error, 'ENOENT')) return null;
      throw new HttpError(
        503,
        'TAKEOUT_INBOX_UNAVAILABLE',
        'No se pudo leer la carpeta de importación.',
      );
    });
  const sources: InboxSource[] = [];
  if (device === null) return sources;
  const add = (source: Omit<InboxSource, 'id'>) => {
    sources.push({ id: sourceId(source.name), ...source });
    if (sources.length > sourceLimit) throw tooMany();
  };
  for (const entry of await visibleEntries(root)) {
    if (!entry.folder) {
      add({ name: entry.name, kind: 'zip' });
      continue;
    }
    const folder = join(root, entry.name);
    const info = await lstat(folder).catch(() => null);
    if (!info?.isDirectory()) continue;
    if (info.dev === device) {
      add({ name: entry.name, kind: 'folder' });
      continue;
    }
    add({ name: entry.name, kind: 'folder', disk: true });
    const children = await visibleEntries(folder).catch(() => []);
    for (const child of children)
      add({
        name: `${entry.name}/${child.name}`,
        kind: child.folder ? 'folder' : 'zip',
      });
  }
  return sources.sort((left, right) =>
    left.name.localeCompare(right.name, 'es'),
  );
}

export async function resolveTakeoutSources(root: string, ids: string[]) {
  const sources = await listTakeoutInbox(root);
  const names = new Map(sources.map(({ id, name }) => [id, name]));
  const selected = ids.map((id) => {
    const name = names.get(id);
    if (!name)
      throw new HttpError(
        409,
        'TAKEOUT_SOURCE_CHANGED',
        'La selección cambió. Actualiza la lista de carpetas y ZIP.',
      );
    return name;
  });
  for (const name of selected)
    if (selected.some((other) => other.startsWith(`${name}/`)))
      throw new HttpError(
        409,
        'TAKEOUT_SOURCE_OVERLAP',
        'Elige un disco completo o algunas de sus carpetas, no ambos.',
      );
  return selected.map((name) => join(root, name));
}

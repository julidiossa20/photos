import { createHash } from 'node:crypto';
import { opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { HttpError } from '../../common/errors.js';
import { hasCode } from '../storage/errors.js';
import { inspectDirectory } from '../storage/volume.js';

export async function listTakeoutInbox(root: string) {
  const directory = await inspectDirectory(root)
    .then(() => opendir(root))
    .catch((error: unknown) => {
      if (hasCode(error, 'ENOENT')) return null;
      throw new HttpError(
        503,
        'TAKEOUT_INBOX_UNAVAILABLE',
        'No se pudo leer la carpeta de importación.',
      );
    });
  const sources: { id: string; name: string; kind: 'folder' | 'zip' }[] = [];
  if (!directory) return sources;
  for await (const entry of directory) {
    if (entry.name.startsWith('.')) continue;
    const folder = entry.isDirectory();
    if (!folder && !(entry.isFile() && /\.zip$/i.test(entry.name))) continue;
    sources.push({
      id: createHash('sha256').update(entry.name).digest('hex'),
      name: entry.name,
      kind: folder ? 'folder' : 'zip',
    });
    if (sources.length > 128)
      throw new HttpError(
        422,
        'TAKEOUT_TOO_MANY_PARTS',
        'Deja un máximo de 128 carpetas o ZIP en la bandeja.',
      );
  }
  return sources.sort((left, right) =>
    left.name.localeCompare(right.name, 'es'),
  );
}

export async function resolveTakeoutSources(root: string, ids: string[]) {
  const sources = await listTakeoutInbox(root);
  const names = new Map(sources.map(({ id, name }) => [id, name]));
  return ids.map((id) => {
    const name = names.get(id);
    if (!name)
      throw new HttpError(
        409,
        'TAKEOUT_SOURCE_CHANGED',
        'La selección cambió. Actualiza la lista de carpetas y ZIP.',
      );
    return join(root, name);
  });
}

import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import {
  readTakeoutJson,
  type TakeoutPart,
  takeoutInput,
  takeoutLimits,
  takeoutRevision,
} from './takeout-input.js';

const mediaExtensions = /\.(?:jpe?g|png|mp4)$/i;
const namedSidecar =
  /\.(?:supplemental-metadata|supplemental-metadat|supplemental-meta|supplemental-me)\s*(\(\d+\))?\.json$/i;

type Entry = {
  part: number;
  path: string;
  name: string;
  directory: string;
  size: number;
  revision: string | number | null;
  identity?: string;
};
type Sidecar = Entry & { title: string; filename: string | null };

function relativePath(path: string) {
  const names = path.split('/');
  const takeoutPrefix = names[0] === 'Takeout' ? 1 : 0;
  const group = names[takeoutPrefix]?.normalize('NFKC').toLowerCase();
  if (group === 'google fotos' || group === 'google photos')
    return names.slice(takeoutPrefix + 1).join('/');
  return path;
}

function sidecarFilename(name: string) {
  const match = namedSidecar.exec(name);
  if (!match) {
    const legacy = name.replace(/\.json$/i, '');
    return mediaExtensions.test(legacy) ? legacy : null;
  }
  const base = name.slice(0, match.index);
  const ext = posix.extname(base);
  if (match[1] && mediaExtensions.test(base))
    return base.slice(0, -ext.length) + match[1] + ext;
  return mediaExtensions.test(base) ? base : null;
}

const key = (folder: string, name: string) =>
  `${folder}/${name.normalize('NFC')}`;

function groupByPath(entries: Entry[]) {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const name = key(entry.directory, entry.name);
    const alternatives = groups.get(name) ?? [];
    alternatives.push(entry);
    groups.set(name, alternatives);
  }
  return groups;
}

function candidates(
  byPath: Map<string, Entry[]>,
  sidecar: Sidecar,
  name: string | null,
) {
  const global = name ? (byPath.get(key(sidecar.directory, name)) ?? []) : [];
  const local = global.filter((item) => item.part === sidecar.part);
  return local.length ? local : global;
}

export async function planTakeout(
  parts: TakeoutPart[],
  retainJson = false,
  signal?: AbortSignal,
) {
  if (!parts.length || parts.length > takeoutLimits.parts)
    throw new Error('Indica entre una y 128 partes de Takeout.');
  const media: Entry[] = [];
  const sidecars: Sidecar[] = [];
  const documents = new Map<
    string,
    { bytes: Buffer; data: Record<string, unknown> | null }
  >();
  let jsonBytes = 0;
  let scanned = 0;
  let invalidJson = 0;
  let other = 0;
  let bytes = 0;
  const inventory: {
    part: number;
    path: string;
    entryKind: 'media' | 'auxiliary' | 'incompatible';
    result: 'pending' | 'auxiliary' | 'incompatible';
  }[] = [];
  const annualFolders = new Set<string>();
  const sourceGroups = new Set<string>();
  for (const [part, path] of parts.entries()) {
    const seen = new Set<string>();
    for await (const item of takeoutInput(path)) {
      signal?.throwIfAborted();
      scanned++;
      bytes += item.size;
      if (scanned > takeoutLimits.entries || bytes > takeoutLimits.totalBytes)
        throw new Error('El inventario supera los límites de Takeout.');
      const relative = relativePath(item.path) || item.path;
      const collisionKey = relative.normalize('NFC').toLowerCase();
      if (seen.has(collisionKey))
        throw new Error('Una parte contiene rutas en conflicto.');
      seen.add(collisionKey);
      const name = posix.basename(relative);
      const directory = posix.dirname(relative);
      const entry = {
        part,
        path: item.path,
        name,
        directory,
        size: item.size,
        revision: takeoutRevision(item),
        identity: item.identity,
      };
      if (mediaExtensions.test(name)) {
        media.push(entry);
        inventory.push({
          part: entry.part,
          path: entry.path,
          entryKind: 'media',
          result: 'pending',
        });
        const group = directory.split('/')[0] ?? '.';
        if (/^(?:Fotos del|Photos from) \d{4}$/i.test(group))
          annualFolders.add(group);
        else if (group !== '.') sourceGroups.add(group);
      } else if (/\.json$/i.test(name)) {
        inventory.push({
          part: entry.part,
          path: entry.path,
          entryKind: 'auxiliary',
          result: 'auxiliary',
        });
        const document = await readTakeoutJson(item);
        const data = document?.data;
        if (retainJson && document) {
          jsonBytes += item.size;
          if (jsonBytes > 16 * 1024 ** 2)
            throw new Error(
              'El lote supera el límite de JSON complementarios.',
            );
          documents.set(`${part}:${item.path}`, document);
        }
        const filename = sidecarFilename(name);
        if (!data) {
          invalidJson++;
        } else if (
          (filename || namedSidecar.test(name) || 'photoTakenTime' in data) &&
          typeof data.title === 'string'
        ) {
          if (!mediaExtensions.test(data.title) || /[/\\]/.test(data.title))
            invalidJson++;
          else sidecars.push({ ...entry, title: data.title, filename });
        } else if (
          filename ||
          namedSidecar.test(name) ||
          'photoTakenTime' in data
        ) {
          invalidJson++;
        } else other++;
      } else {
        inventory.push({
          part: entry.part,
          path: entry.path,
          entryKind: 'incompatible',
          result: 'incompatible',
        });
        other++;
      }
    }
  }

  const byPath = groupByPath(media);
  const tentative = new Map<Entry, Sidecar[]>();
  let orphans = 0;
  let ambiguous = 0;
  for (const sidecar of sidecars) {
    const filename = candidates(byPath, sidecar, sidecar.filename);
    const numbered = namedSidecar.exec(sidecar.name)?.[1];
    const extension = posix.extname(sidecar.title);
    const expectedNumbered = numbered
      ? sidecar.title.slice(0, -extension.length) + numbered + extension
      : null;
    const title =
      expectedNumbered === sidecar.filename && expectedNumbered
        ? filename
        : candidates(byPath, sidecar, sidecar.title);
    const possible = [...new Set([...filename, ...title])];
    const marker = namedSidecar.exec(sidecar.name);
    const truncated =
      marker && !numbered
        ? sidecar.name.slice(0, marker.index).normalize('NFC')
        : '';
    if (!possible.length) orphans++;
    else if (
      possible.length !== 1 ||
      (sidecar.filename
        ? !title.length || !filename.length
        : !truncated || !sidecar.title.normalize('NFC').startsWith(truncated))
    )
      ambiguous++;
    else {
      const item = possible[0];
      if (!item) continue;
      tentative.set(item, [...(tentative.get(item) ?? []), sidecar]);
    }
  }
  let matched = 0;
  let crossPart = 0;
  const associations = new Map<Entry, Sidecar>();
  for (const [item, matches] of tentative) {
    if (matches.length !== 1) ambiguous += matches.length;
    else if (matches[0]) {
      associations.set(item, matches[0]);
      matched++;
      if (matches[0]?.part !== item.part) crossPart++;
    }
  }
  const summary = {
    parts: parts.length,
    scanned,
    bytes,
    media: media.length,
    photos: media.filter((item) => !/\.mp4$/i.test(item.name)).length,
    videos: media.filter((item) => /\.mp4$/i.test(item.name)).length,
    sidecars: sidecars.length,
    invalidJson,
    other,
    matched,
    unmatchedMedia: media.length - matched,
    orphans,
    ambiguous,
    crossPart,
    annualFolders: annualFolders.size,
    sourceGroups: sourceGroups.size,
  };
  return { summary, media, documents, associations, inventory };
}

export async function inspectTakeout(parts: string[]) {
  return (await planTakeout(parts)).summary;
}

export function inventoryRevision(
  plan: Awaited<ReturnType<typeof planTakeout>>,
) {
  const hash = createHash('sha256');
  for (const encoded of plan.inventory
    .map((item) => JSON.stringify(item))
    .sort())
    hash.update(encoded);
  for (const encoded of plan.media.map((item) => JSON.stringify(item)).sort())
    hash.update(encoded);
  for (const [source, { bytes }] of [...plan.documents].sort(
    ([first], [second]) => first.localeCompare(second),
  )) {
    hash.update(JSON.stringify([source, bytes.length]));
    hash.update(bytes);
  }
  return hash.digest('hex');
}

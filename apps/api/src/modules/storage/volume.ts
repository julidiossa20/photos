import { constants } from 'node:fs';
import {
  access,
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rmdir,
  unlink,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, parse, resolve } from 'node:path';
import { hasCode, StorageError, storageFailure } from './errors.js';

const markerName = '.photos-volume';
const temporaryName = /^write-[a-zA-Z0-9]{6}$/;

export async function inspectDirectory(path: string, device?: number) {
  const info = await lstat(path);
  if (!info.isDirectory() || (device !== undefined && info.dev !== device))
    throw new StorageError('STORAGE_UNAVAILABLE');
  return info;
}

export async function syncDirectory(path: string) {
  if (process.platform === 'win32') return;
  const handle = await open(path, constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export async function openRegularFile(
  path: string,
  device: number,
  writable = false,
) {
  const before = await lstat(path);
  if (!before.isFile() || before.dev !== device)
    throw new StorageError('STORAGE_UNAVAILABLE');
  const handle = await open(
    path,
    (writable ? constants.O_RDWR : constants.O_RDONLY) |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0),
  );
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.dev !== device || info.ino !== before.ino)
      throw new StorageError('STORAGE_UNAVAILABLE');
    return { handle, size: info.size };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

async function inspectRoot(root: string) {
  if (!isAbsolute(root)) throw new StorageError('STORAGE_UNAVAILABLE');
  const absolute = resolve(root);
  const base = parse(absolute).root;
  if (!base || base === absolute) throw new StorageError('STORAGE_UNAVAILABLE');
  const ancestors = [];
  for (let path = absolute; path !== base; path = dirname(path))
    ancestors.push(path);
  for (const path of ancestors.reverse().slice(0, -1))
    await inspectDirectory(path);
  return inspectDirectory(absolute);
}

export async function ensureDirectory(path: string, device: number) {
  let created = false;
  try {
    await mkdir(path, { mode: 0o700 });
    created = true;
  } catch (error) {
    if (!hasCode(error, 'EEXIST')) throw error;
  }
  await inspectDirectory(path, device);
  if (created) await syncDirectory(dirname(path));
}

export type StorageSettings = {
  root: string;
  volumeId: string;
  maxBytes: number;
  quotaBytes?: number;
  requireMount?: boolean;
};

async function inspectVolumeRoot(settings: StorageSettings) {
  const info = await inspectRoot(settings.root);
  if (settings.requireMount) {
    if (process.platform !== 'linux')
      throw new StorageError('STORAGE_UNAVAILABLE');
    const mounts = await readFile('/proc/self/mountinfo', 'utf8');
    const mounted = mounts.split('\n').some((record) => {
      const mountPoint = record
        .split(' ')[4]
        ?.replace(/\\([0-7]{3})/g, (_, octal: string) =>
          String.fromCharCode(Number.parseInt(octal, 8)),
        );
      return mountPoint === settings.root;
    });
    if (!mounted) throw new StorageError('STORAGE_UNAVAILABLE');
  }
  return info;
}

export async function checkVolume(settings: StorageSettings) {
  const { root, volumeId } = settings;
  try {
    const info = await inspectVolumeRoot(settings);
    const marker = await openRegularFile(join(root, markerName), info.dev);
    try {
      const expected = Buffer.from(`${volumeId}\n`);
      if (marker.size !== expected.length)
        throw new StorageError('STORAGE_UNAVAILABLE');
      const contents = Buffer.alloc(expected.length);
      const { bytesRead } = await marker.handle.read(
        contents,
        0,
        contents.length,
        0,
      );
      if (bytesRead !== contents.length || !contents.equals(expected))
        throw new StorageError('STORAGE_UNAVAILABLE');
    } finally {
      await marker.handle.close();
    }
    await access(root, constants.W_OK | constants.X_OK);
    for (const folder of ['temporary', 'originals']) {
      const path = join(root, folder);
      await inspectDirectory(path, info.dev);
      await access(path, constants.W_OK | constants.X_OK);
    }
    return info.dev;
  } catch (error) {
    throw storageFailure(error);
  }
}

export async function initializeVolume(settings: StorageSettings) {
  const { root, volumeId } = settings;
  try {
    const { dev } = await inspectVolumeRoot(settings);
    const entries = await readdir(root);
    if (entries.includes(markerName)) {
      await checkVolume(settings);
      return;
    }
    if (entries.some((name) => name !== 'originals' && name !== 'temporary'))
      throw new StorageError('STORAGE_UNAVAILABLE');
    for (const folder of entries) {
      const path = join(root, folder);
      await inspectDirectory(path, dev);
      if ((await readdir(path)).length !== 0)
        throw new StorageError('STORAGE_UNAVAILABLE');
    }
    const temporaryRoot = join(root, 'temporary');
    for (const path of [temporaryRoot, join(root, 'originals')])
      await ensureDirectory(path, dev);
    const temporary = await mkdtemp(join(temporaryRoot, 'write-'));
    const path = join(temporary, 'data');
    try {
      const handle = await open(path, 'wx', 0o600);
      try {
        await handle.writeFile(`${volumeId}\n`);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await link(path, join(root, markerName));
      await syncDirectory(root);
    } finally {
      await removeTemporary(temporary);
    }
    await checkVolume(settings);
  } catch (error) {
    throw storageFailure(error);
  }
}

export async function removeTemporary(directory: string) {
  try {
    await unlink(join(directory, 'data'));
  } catch (error) {
    if (!hasCode(error, 'ENOENT')) throw error;
  }
  await rmdir(directory);
}

// Intended for offline maintenance with all writers stopped.
export async function cleanTemporaries(settings: StorageSettings) {
  try {
    const dev = await checkVolume(settings);
    const root = join(settings.root, 'temporary');
    let removed = 0;
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !temporaryName.test(entry.name)) continue;
      const directory = join(root, entry.name);
      await inspectDirectory(directory, dev);
      const files = await readdir(directory, { withFileTypes: true });
      if (files.some((file) => file.name !== 'data' || !file.isFile()))
        continue;
      await removeTemporary(directory);
      removed++;
    }
    return removed;
  } catch (error) {
    throw storageFailure(error);
  }
}

import { execFile } from 'node:child_process';
import { mkdtemp, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { MediaMime } from '@photos/shared';
import { detectMediaFormat } from '../storage/formats.js';
import { openOriginal } from '../storage/originals.js';
import {
  checkVolume,
  ensureDirectory,
  inspectDirectory,
  openRegularFile,
  removeTemporary,
  type StorageSettings,
  syncDirectory,
} from '../storage/volume.js';
import { photoHash } from './photo-hash.js';

export const derivativeKinds = ['thumbnail', 'preview'] as const;
export type DerivativeKind = (typeof derivativeKinds)[number];
const execute = promisify(execFile);
const limits = {
  timeout: 20_000,
  killSignal: 'SIGKILL',
  maxBuffer: 64 * 1024,
  windowsHide: true,
} as const;
function runFfmpeg(args: string[]) {
  const options = { ...limits, encoding: 'buffer' } as const;
  return process.platform === 'linux'
    ? execute(
        'prlimit',
        ['--as=1073741824', '--cpu=20', '--', 'ffmpeg', ...args],
        options,
      )
    : execute('ffmpeg', args, options);
}
const orientationFilters: Readonly<Record<number, string>> = {
  2: 'hflip',
  3: 'hflip,vflip',
  4: 'vflip',
  5: 'transpose=clock_flip',
  6: 'transpose=clock',
  7: 'transpose=cclock_flip',
  8: 'transpose=cclock',
};
const inputFormat: Record<MediaMime, string> = {
  'image/jpeg': 'jpeg_pipe',
  'image/png': 'png_pipe',
  'video/mp4': 'mov',
};

function derivativePath(
  storage: StorageSettings,
  owner: string,
  media: string,
) {
  const root = join(storage.root, 'derivatives');
  const library = join(root, owner);
  return [root, library, join(library, media)] as const;
}

export async function stageDerivatives(
  storage: StorageSettings,
  media: {
    id: string;
    owner: string;
    sha256: string;
    mime: MediaMime;
    orientation: number | null;
  },
) {
  const device = await checkVolume(storage);
  const original = await openOriginal(storage, media.owner, media.sha256);
  original.stream.destroy();
  const originalPath = join(
    storage.root,
    'originals',
    media.owner,
    media.sha256.slice(0, 2),
    media.sha256,
  );
  const folders = derivativePath(storage, media.owner, media.id);
  for (const folder of folders) await ensureDirectory(folder, device);

  const video = media.mime === 'video/mp4';
  let hash: string | null = null;
  const orient =
    !video && media.orientation
      ? orientationFilters[media.orientation]
      : undefined;
  const stagedFiles: { temporary: string; kind: DerivativeKind }[] = [];
  async function dispose() {
    await Promise.all(
      stagedFiles.map(({ temporary }) => removeTemporary(temporary)),
    );
  }
  try {
    for (const kind of derivativeKinds) {
      const maxSize = kind === 'thumbnail' ? 320 : 1280;
      const scale = `scale=w=min(iw\\,${maxSize}):h=min(ih\\,${maxSize}):force_original_aspect_ratio=decrease`;
      const temporary = await mkdtemp(
        join(storage.root, 'temporary', 'write-'),
      );
      stagedFiles.push({ temporary, kind });
      const staged = join(temporary, 'data');
      const args = [
        '-v',
        'error',
        '-nostdin',
        '-n',
        '-threads',
        '1',
        '-filter_threads',
        '1',
        '-max_alloc',
        '33554432',
        '-protocol_whitelist',
        'file',
        '-f',
        inputFormat[media.mime],
        ...(video
          ? ['-enable_drefs', '0', '-use_absolute_path', '0']
          : ['-noautorotate']),
        '-i',
        originalPath,
        '-map',
        '0:V:0',
        '-frames:v',
        '1',
        '-vf',
        orient ? `${orient},${scale}` : scale,
        '-an',
        '-sn',
        '-dn',
        '-map_metadata',
        '-1',
        '-threads',
        '1',
        '-q:v',
        '4',
        '-vcodec',
        'mjpeg',
        '-fs',
        '8388608',
        '-f',
        'mjpeg',
        staged,
      ];
      await runFfmpeg(args);
      const output = await openRegularFile(staged, device, true);
      try {
        if (
          output.size > 8 * 1024 ** 2 ||
          (await detectMediaFormat(output.handle, output.size)) !== 'image/jpeg'
        )
          throw new Error('Derivado inválido.');
        await output.handle.sync();
      } finally {
        await output.handle.close();
      }
      if (!video && kind === 'thumbnail') {
        const { stdout } = await runFfmpeg([
          '-v',
          'error',
          '-nostdin',
          '-threads',
          '1',
          '-filter_threads',
          '1',
          '-protocol_whitelist',
          'file,pipe',
          '-f',
          'jpeg_pipe',
          '-i',
          staged,
          '-vf',
          'scale=9:8,format=gray',
          '-frames:v',
          '1',
          '-threads',
          '1',
          '-f',
          'rawvideo',
          'pipe:1',
        ]);
        hash = photoHash(stdout);
      }
    }
    return {
      hash,
      async publish() {
        for (const { temporary, kind } of stagedFiles)
          await rename(
            join(temporary, 'data'),
            join(folders[2], `${kind}.jpg`),
          );
        await syncDirectory(folders[2]);
      },
      dispose,
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}

export async function readDerivative(
  storage: StorageSettings,
  owner: string,
  media: string,
  kind: DerivativeKind,
) {
  const dev = await checkVolume(storage);
  const folders = derivativePath(storage, owner, media);
  for (const folder of folders) await inspectDirectory(folder, dev);
  const derivative = await openRegularFile(
    join(folders[2], `${kind}.jpg`),
    dev,
  );
  return {
    size: derivative.size,
    stream: derivative.handle.createReadStream(),
  };
}

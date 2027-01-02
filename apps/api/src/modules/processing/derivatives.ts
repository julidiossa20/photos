import { execFile } from 'node:child_process';
import { mkdtemp, rename, rm } from 'node:fs/promises';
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
import {
  classifyProcessingFailure,
  type ProcessingFailure,
} from './failures.js';
import { assessPhoto, photoHash } from './photo-hash.js';

const imageKinds = ['thumbnail', 'preview'] as const;
export const derivativeKinds = [...imageKinds, 'video'] as const;
function derivativeName(kind: DerivativeKind) {
  return kind === 'video' ? 'video.mp4' : `${kind}.jpg`;
}
export type DerivativeKind = (typeof derivativeKinds)[number];
const execute = promisify(execFile);
const limits = {
  timeout: 20_000,
  killSignal: 'SIGKILL',
  maxBuffer: 64 * 1024,
  windowsHide: true,
} as const;
function runFfmpeg(args: string[], video = false) {
  const options = {
    ...limits,
    timeout: video ? 90_000 : limits.timeout,
    encoding: 'buffer',
  } as const;
  return process.platform === 'linux'
    ? execute(
        'prlimit',
        [
          '--as=1073741824',
          video ? '--cpu=90' : '--cpu=20',
          '--',
          'ffmpeg',
          ...args,
        ],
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
    durationSeconds?: number | null;
    family?: boolean;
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
  let quality: { focus: number; exposure: number } | undefined;
  const orient =
    !video && media.orientation
      ? orientationFilters[media.orientation]
      : undefined;
  const stagedFiles: { temporary: string; kind: DerivativeKind }[] = [];
  let playbackFailure: ProcessingFailure | undefined;
  async function dispose() {
    await Promise.all(
      stagedFiles.map(({ temporary }) => removeTemporary(temporary)),
    );
  }
  // Video stills skip the usual black first frame: a short seek plus the
  // thumbnail filter pick a representative frame, with the first frame as fallback.
  const seek = video && (media.durationSeconds ?? 0) >= 3 ? ['-ss', '1'] : [];
  function derivativeArgs(
    kind: DerivativeKind,
    staged: string,
    representative: boolean,
  ) {
    const playback = kind === 'video';
    const maxSize = kind === 'thumbnail' ? 320 : playback ? 960 : 1280;
    const scale = `scale=w=min(iw\\,${maxSize}):h=min(ih\\,${maxSize}):force_original_aspect_ratio=decrease`;
    const filter = playback
      ? `${scale}:force_divisible_by=2`
      : representative
        ? `thumbnail=n=12,${scale}`
        : orient
          ? `${orient},${scale}`
          : scale;
    return [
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
      ...(representative ? seek : []),
      '-i',
      originalPath,
      '-map',
      '0:V:0',
      ...(playback ? ['-map', '0:a:0?'] : ['-frames:v', '1']),
      '-vf',
      filter,
      ...(playback ? [] : ['-an']),
      '-sn',
      '-dn',
      '-map_metadata',
      '-1',
      '-threads',
      '1',
      ...(playback
        ? [
            '-c:v',
            'libx264',
            '-preset',
            'ultrafast',
            '-pix_fmt',
            'yuv420p',
            '-maxrate',
            '1800k',
            '-bufsize',
            '3600k',
            '-c:a',
            'aac',
            '-b:a',
            '96k',
            '-movflags',
            '+faststart',
            '-map_chapters',
            '-1',
            '-f',
            'mp4',
          ]
        : ['-q:v', '4', '-vcodec', 'mjpeg', '-fs', '8388608', '-f', 'mjpeg']),
      staged,
    ];
  }
  async function render(
    kind: DerivativeKind,
    staged: string,
    representative: boolean,
  ): Promise<void> {
    const playback = kind === 'video';
    try {
      await runFfmpeg(derivativeArgs(kind, staged, representative), playback);
      const output = await openRegularFile(staged, device, true);
      try {
        if (
          (!playback && output.size > 8 * 1024 ** 2) ||
          (await detectMediaFormat(output.handle, output.size)) !==
            (playback ? 'video/mp4' : 'image/jpeg')
        )
          throw new Error('Derivado inválido.');
        await output.handle.sync();
      } finally {
        await output.handle.close();
      }
    } catch (error) {
      if (
        !representative ||
        !['unsupported', 'corrupt', 'unknown'].includes(
          classifyProcessingFailure(error),
        )
      )
        throw error;
      // ffmpeg runs with -n, so a partial output must go before the fallback.
      await rm(staged, { force: true });
      await render(kind, staged, false);
    }
  }
  try {
    const kinds: readonly DerivativeKind[] =
      video && media.family ? derivativeKinds : imageKinds;
    for (const kind of kinds) {
      const playback = kind === 'video';
      const temporary = await mkdtemp(
        join(storage.root, 'temporary', 'write-'),
      );
      const entry = { temporary, kind };
      stagedFiles.push(entry);
      const staged = join(temporary, 'data');
      try {
        await render(kind, staged, video && !playback);
      } catch (error) {
        const failure = classifyProcessingFailure(error);
        // Stills stay publishable when only the playback copy cannot be encoded.
        if (!playback || ['space', 'permission', 'storage'].includes(failure))
          throw error;
        stagedFiles.splice(stagedFiles.indexOf(entry), 1);
        await removeTemporary(temporary);
        playbackFailure = 'playback';
        continue;
      }
      if (!video && kind === 'thumbnail') {
        hash = photoHash((await sample(staged, '9:8')).stdout);
        const { stdout } = await sample(staged, '96:96');
        if (stdout.length === 96 * 96) quality = assessPhoto(stdout);
      }
    }
    return {
      hash,
      quality,
      failure: playbackFailure ?? null,
      async publish() {
        for (const { temporary, kind } of stagedFiles)
          await rename(
            join(temporary, 'data'),
            join(folders[2], derivativeName(kind)),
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

export async function derivativeExists(
  storage: StorageSettings,
  owner: string,
  media: string,
  kind: DerivativeKind,
) {
  const dev = await checkVolume(storage);
  const folders = derivativePath(storage, owner, media);
  try {
    for (const folder of folders) await inspectDirectory(folder, dev);
    const file = await openRegularFile(
      join(folders[2], derivativeName(kind)),
      dev,
    );
    await file.handle.close();
    return file.size > 0;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      return false;
    throw error;
  }
}

export async function readDerivative(
  storage: StorageSettings,
  owner: string,
  media: string,
  kind: DerivativeKind,
  selectRange?: (size: number) => { start: number; end: number } | null,
) {
  const dev = await checkVolume(storage);
  const folders = derivativePath(storage, owner, media);
  for (const folder of folders) await inspectDirectory(folder, dev);
  const derivative = await openRegularFile(
    join(folders[2], derivativeName(kind)),
    dev,
  );
  try {
    const range = selectRange?.(derivative.size) ?? undefined;
    return {
      size: derivative.size,
      range,
      stream: derivative.handle.createReadStream(range),
    };
  } catch (error) {
    await derivative.handle.close();
    throw error;
  }
}
function sample(staged: string, size: string) {
  return runFfmpeg([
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
    `scale=${size},format=gray`,
    '-frames:v',
    '1',
    '-threads',
    '1',
    '-f',
    'rawvideo',
    'pipe:1',
  ]);
}

export async function thumbnailQuality(
  storage: StorageSettings,
  owner: string,
  id: string,
) {
  const dev = await checkVolume(storage);
  const folders = derivativePath(storage, owner, id);
  for (const folder of folders) await inspectDirectory(folder, dev);
  const path = join(folders[2], derivativeName('thumbnail'));
  const file = await openRegularFile(path, dev);
  try {
    const { stdout } = await sample(path, '96:96');
    if (stdout.length !== 96 * 96) throw new Error('Miniatura incompleta.');
    return assessPhoto(stdout);
  } finally {
    await file.handle.close();
  }
}

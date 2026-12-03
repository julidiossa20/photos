import { execFile } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import { basename, isAbsolute, resolve } from 'node:path';
import { promisify } from 'node:util';
import { detectMediaFormat } from '../storage/formats.js';
import { openRegularFile } from '../storage/volume.js';
import { normalizeMetadata } from './normalize.js';

const execute = promisify(execFile);

export class MetadataError extends Error {
  constructor(
    readonly code:
      | 'INVALID_ORIGINAL'
      | 'EXTRACTOR_TIMEOUT'
      | 'EXTRACTOR_OUTPUT'
      | 'EXTRACTOR_FAILED',
  ) {
    super(
      {
        INVALID_ORIGINAL: 'El archivo no es un original multimedia compatible.',
        EXTRACTOR_TIMEOUT: 'El extractor superó el tiempo permitido.',
        EXTRACTOR_OUTPUT:
          'El extractor devolvió una salida inválida o demasiado grande.',
        EXTRACTOR_FAILED: 'No se pudo ejecutar el extractor multimedia.',
      }[code],
    );
    this.name = 'MetadataError';
  }
}

export async function readExtractorJson(
  executable: string,
  args: string[],
  timeout = 15_000,
): Promise<unknown> {
  let output: string;
  try {
    const result = await execute(executable, args, {
      encoding: 'utf8',
      timeout,
      maxBuffer: 2 * 1024 * 1024,
      killSignal: 'SIGKILL',
      windowsHide: true,
    });
    output = result.stdout;
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
    )
      throw new MetadataError('EXTRACTOR_OUTPUT');
    if (error instanceof Error && 'killed' in error && error.killed === true)
      throw new MetadataError('EXTRACTOR_TIMEOUT');
    throw new MetadataError('EXTRACTOR_FAILED');
  }
  try {
    return JSON.parse(output) as unknown;
  } catch {
    throw new MetadataError('EXTRACTOR_OUTPUT');
  }
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new MetadataError('EXTRACTOR_OUTPUT');
  return value as Record<string, unknown>;
}

function runExtractor(executable: 'exiftool' | 'ffprobe', args: string[]) {
  if (process.platform === 'linux')
    return readExtractorJson('prlimit', [
      '--as=1073741824',
      '--cpu=15',
      '--',
      executable,
      ...args,
    ]);
  return readExtractorJson(executable, args);
}

export async function extractMetadata(
  file: string,
  options: { originalName?: string; takeout?: unknown } = {},
) {
  if (!isAbsolute(file)) throw new MetadataError('INVALID_ORIGINAL');
  const path = resolve(file);
  const original = await lstat(path).catch(() => null);
  if (!original?.isFile()) throw new MetadataError('INVALID_ORIGINAL');
  const mime = await (async () => {
    const { handle, size } = await openRegularFile(path, original.dev);
    try {
      return await detectMediaFormat(handle, size);
    } finally {
      await handle.close();
    }
  })().catch(() => {
    throw new MetadataError('INVALID_ORIGINAL');
  });

  const result = await runExtractor('exiftool', [
    '-config',
    '',
    '-j',
    '-G1',
    '-s',
    '-n',
    '-struct',
    '-u',
    '--',
    path,
  ]);
  if (!Array.isArray(result) || result.length !== 1)
    throw new MetadataError('EXTRACTOR_OUTPUT');
  const exif = object(result[0]);
  if (exif['ExifTool:Error']) throw new MetadataError('EXTRACTOR_FAILED');
  // SourceFile and System tags describe the local filesystem, not the original.
  delete exif.SourceFile;
  for (const key of Object.keys(exif))
    if (key.startsWith('System:')) delete exif[key];

  let probe: Record<string, unknown> | undefined;
  if (mime === 'video/mp4') {
    probe = object(
      await runExtractor('ffprobe', [
        '-v',
        'error',
        '-max_alloc',
        '33554432',
        '-max_streams',
        '32',
        '-protocol_whitelist',
        'file',
        '-enable_drefs',
        '0',
        '-use_absolute_path',
        '0',
        '-f',
        'mov',
        '-show_format',
        '-show_streams',
        '-of',
        'json',
        '-i',
        path,
      ]),
    );
    const format = object(probe.format);
    if (
      !Array.isArray(probe.streams) ||
      !probe.streams.some(
        (stream) =>
          object(stream).codec_type === 'video' &&
          (!object(stream).disposition ||
            object(object(stream).disposition).attached_pic !== 1),
      )
    )
      throw new MetadataError('EXTRACTOR_OUTPUT');
    delete format.filename;
  }

  return {
    metadata: normalizeMetadata({
      originalName: options.originalName ?? basename(path),
      size: original.size,
      mime,
      exif,
      probe,
      takeout: options.takeout,
    }),
    privateTags: { exif, probe: probe ?? null },
  };
}

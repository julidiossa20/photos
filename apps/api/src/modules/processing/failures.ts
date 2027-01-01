import type { ProcessingFailure } from '@photos/shared';
import { hasCode, StorageError } from '../storage/errors.js';

export type { ProcessingFailure };

// Only a fixed category is stored: paths and tool output never leave the worker.
export function classifyProcessingFailure(error: unknown): ProcessingFailure {
  if (error instanceof StorageError)
    return error.code === 'STORAGE_FULL'
      ? 'space'
      : error.code === 'INVALID_MEDIA'
        ? 'corrupt'
        : 'storage';
  if (hasCode(error, 'ENOSPC', 'EDQUOT')) return 'space';
  if (hasCode(error, 'EACCES', 'EPERM', 'EROFS')) return 'permission';
  if (hasCode(error, 'ENOENT', 'EIO', 'ENOTDIR', 'ESTALE')) return 'storage';
  if (!(error instanceof Error)) return 'unknown';
  if (
    ('killed' in error && error.killed === true) ||
    ('signal' in error && error.signal === 'SIGKILL')
  )
    return 'timeout';
  if (error.message === 'Derivado inválido.') return 'corrupt';
  const stderr =
    'stderr' in error
      ? Buffer.isBuffer(error.stderr)
        ? error.stderr.toString('utf8', 0, 4096)
        : String(error.stderr ?? '')
      : '';
  if (
    /not supported|unsupported|unknown (?:codec|decoder)|decoder .* not found/i.test(
      stderr,
    )
  )
    return 'unsupported';
  if (
    /invalid data|moov atom not found|corrupt|truncated|error while decoding|could not find codec parameters/i.test(
      stderr,
    )
  )
    return 'corrupt';
  return 'unknown';
}

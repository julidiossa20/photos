import { describe, expect, it } from 'vitest';
import { classifyProcessingFailure } from '../src/modules/processing/failures.js';
import { StorageError } from '../src/modules/storage/errors.js';

function failure(message: string, fields: Record<string, unknown>) {
  return Object.assign(new Error(message), fields);
}

describe('classifyProcessingFailure', () => {
  it('distingue espacio, permisos y almacenamiento sin exponer rutas', () => {
    expect(classifyProcessingFailure(new StorageError('STORAGE_FULL'))).toBe(
      'space',
    );
    expect(classifyProcessingFailure(new StorageError('INVALID_MEDIA'))).toBe(
      'corrupt',
    );
    expect(
      classifyProcessingFailure(failure('/data/x', { code: 'EACCES' })),
    ).toBe('permission');
    expect(
      classifyProcessingFailure(failure('/data/x', { code: 'ENOENT' })),
    ).toBe('storage');
  });

  it('clasifica los fallos de ffmpeg por su salida de error', () => {
    expect(classifyProcessingFailure(failure('ffmpeg', { killed: true }))).toBe(
      'timeout',
    );
    expect(
      classifyProcessingFailure(
        failure('ffmpeg', { stderr: Buffer.from('moov atom not found') }),
      ),
    ).toBe('corrupt');
    expect(
      classifyProcessingFailure(
        failure('ffmpeg', { stderr: 'Decoder (codec hevc) not found' }),
      ),
    ).toBe('unsupported');
    expect(classifyProcessingFailure('fallo')).toBe('unknown');
  });
});

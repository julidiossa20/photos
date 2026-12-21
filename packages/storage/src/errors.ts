const messages = {
  STORAGE_UNAVAILABLE: 'El almacenamiento multimedia no está disponible.',
  STORAGE_FULL: 'El almacenamiento multimedia no tiene espacio disponible.',
  STORAGE_ABORTED: 'Se canceló la escritura del original.',
  INVALID_STORAGE_KEY: 'Identificador de almacenamiento inválido.',
  INVALID_MEDIA:
    'El archivo multimedia está incompleto o tiene un formato no soportado.',
  MEDIA_TOO_LARGE: 'El archivo supera el límite de almacenamiento.',
  ORIGINAL_NOT_FOUND: 'El original no está disponible.',
  ORIGINAL_CONFLICT: 'El original existente no coincide con su clave.',
} as const;

export class StorageError extends Error {
  constructor(
    readonly code: keyof typeof messages,
    cause?: unknown,
  ) {
    super(messages[code], { cause });
    this.name = 'StorageError';
  }
}

export function hasCode(error: unknown, ...codes: string[]) {
  return (
    error instanceof Error &&
    'code' in error &&
    codes.some((code) => error.code === code)
  );
}

export function storageFailure(error: unknown) {
  if (error instanceof StorageError) return error;
  if (hasCode(error, 'ABORT_ERR'))
    return new StorageError('STORAGE_ABORTED', error);
  return new StorageError(
    hasCode(error, 'ENOSPC', 'EDQUOT') ? 'STORAGE_FULL' : 'STORAGE_UNAVAILABLE',
    error,
  );
}

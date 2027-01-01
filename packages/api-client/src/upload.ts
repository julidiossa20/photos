import type { ApiFailure } from '@photos/shared';
import { ApiError, httpMessages } from './errors.js';

export type UploadProgress = (loaded: number, total: number) => void;

/**
 * Uploads a file with byte-level progress. Fetch cannot report upload progress
 * in every browser, so this single helper uses XMLHttpRequest.
 */
export function sendWithProgress<T>(
  url: string,
  body: Blob,
  headers: Headers,
  signal?: AbortSignal,
  onProgress?: UploadProgress,
  deadline = 600_000,
) {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const request = new XMLHttpRequest();
    request.open('POST', url);
    request.timeout = deadline;
    request.responseType = 'text';
    headers.forEach((value, key) => {
      request.setRequestHeader(key, value);
    });
    const abort = () => request.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const done = () => signal?.removeEventListener('abort', abort);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded, event.total);
    };
    request.onload = () => {
      done();
      let parsed: unknown = null;
      try {
        parsed = request.responseText ? JSON.parse(request.responseText) : null;
      } catch {
        parsed = null;
      }
      if (request.status >= 200 && request.status < 300) {
        onProgress?.(body.size, body.size);
        resolve((request.status === 204 ? undefined : parsed) as T);
        return;
      }
      const failure = parsed as Partial<ApiFailure> | null;
      reject(
        new ApiError(
          request.status,
          failure?.error?.code ?? 'HTTP_ERROR',
          failure?.error?.message ??
            httpMessages[request.status] ??
            'No se pudo completar la solicitud.',
          failure?.error?.requestId,
          failure?.error?.issues,
        ),
      );
    };
    request.onerror = () => {
      done();
      reject(
        new ApiError(
          503,
          'NETWORK_ERROR',
          'No pudimos conectar con el servidor. Vuelve a intentarlo.',
        ),
      );
    };
    request.ontimeout = () => {
      done();
      reject(
        new ApiError(
          408,
          'REQUEST_TIMEOUT',
          'El servidor tardó demasiado en responder. Vuelve a intentarlo.',
        ),
      );
    };
    request.onabort = () => {
      done();
      reject(
        signal?.reason ?? new DOMException('Upload aborted', 'AbortError'),
      );
    };
    request.send(body);
  });
}

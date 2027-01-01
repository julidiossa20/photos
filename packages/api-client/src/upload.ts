import type { ApiFailure } from '@photos/shared';
import { ApiError, httpMessages } from './errors.js';

/** queued is true while the server is busy and the upload waits its turn. */
export type UploadProgress = (
  loaded: number,
  total: number,
  queued?: boolean,
) => void;

const busyLimit = 600_000;

function pause(milliseconds: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, milliseconds);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

function retryAfterSeconds(value: string | null) {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds);
  const date = Date.parse(value);
  return Number.isNaN(date)
    ? undefined
    : Math.max(0, (date - Date.now()) / 1000);
}

/**
 * The server accepts two simultaneous uploads and answers the rest with
 * 429 UPLOAD_BUSY; this waits the announced time and tries again, so the
 * queue is transparent. Other errors and waits longer than ten minutes fail.
 */
export async function retryWhileBusy<T>(
  run: () => Promise<T>,
  signal?: AbortSignal,
  onQueued?: () => void,
) {
  const started = Date.now();
  for (;;) {
    try {
      return await run();
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        error.code !== 'UPLOAD_BUSY' ||
        Date.now() - started > busyLimit
      )
        throw error;
      onQueued?.();
      const seconds = Math.min(30, Math.max(1, error.retryAfter ?? 2));
      await pause(seconds * 1000 + Math.random() * 500, signal);
    }
  }
}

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
      const error = new ApiError(
        request.status,
        failure?.error?.code ?? 'HTTP_ERROR',
        failure?.error?.message ??
          httpMessages[request.status] ??
          'No se pudo completar la solicitud.',
        failure?.error?.requestId,
        failure?.error?.issues,
      );
      error.retryAfter = retryAfterSeconds(
        request.getResponseHeader('Retry-After'),
      );
      reject(error);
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

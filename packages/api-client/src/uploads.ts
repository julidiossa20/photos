import type {
  UploadCompletion,
  UploadSession,
  UploadSessionInput,
} from '@photos/shared';
import { ApiError } from './errors.js';
import type { createSession } from './session.js';
import { retryWhileBusy } from './upload.js';

const sessionPath = (id: string) =>
  `/uploads/sessions/${encodeURIComponent(id)}`;

/** Resumable uploads: create, send chunks at the server offset and complete. */
export function uploadsClient({
  authenticated,
}: ReturnType<typeof createSession>) {
  const getUploadSession = (id: string, signal?: AbortSignal) =>
    authenticated<UploadSession>(sessionPath(id), {}, signal);
  return {
    /** Returns the existing session when `clientUploadId` was already used. */
    createUploadSession: (input: UploadSessionInput, signal?: AbortSignal) =>
      authenticated<UploadSession>(
        '/uploads/sessions',
        { method: 'POST', body: JSON.stringify(input) },
        signal,
      ),
    getUploadSession,
    /**
     * Sends `chunk` (at most `session.chunkSize` bytes) at `offset` and returns
     * the offset stored by the server. When the server holds another offset,
     * the current one is returned so the caller continues from there.
     */
    uploadChunk: async (
      id: string,
      offset: number,
      chunk: Blob | ArrayBuffer | ArrayBufferView,
      signal?: AbortSignal,
    ): Promise<{ offset: number }> => {
      const body =
        chunk instanceof Blob ? chunk : new Blob([chunk as BlobPart]);
      try {
        return await authenticated<{ offset: number }>(
          sessionPath(id),
          {
            method: 'PUT',
            body,
            headers: {
              'Content-Type': 'application/offset+octet-stream',
              'Upload-Offset': String(offset),
            },
          },
          signal,
          120_000,
        );
      } catch (error) {
        if (
          error instanceof ApiError &&
          error.status === 409 &&
          error.code === 'UPLOAD_OFFSET_MISMATCH'
        )
          return { offset: (await getUploadSession(id, signal)).offset };
        throw error;
      }
    },
    /**
     * Hands the received file to Photos or Documents. `status: 'processing'`
     * means the transfer is complete and the server is still incorporating it.
     */
    completeUploadSession: (id: string, signal?: AbortSignal) =>
      retryWhileBusy(
        () =>
          authenticated<UploadCompletion>(
            `${sessionPath(id)}/complete`,
            { method: 'POST' },
            signal,
            310_000,
          ),
        signal,
      ),
    cancelUploadSession: (id: string, signal?: AbortSignal) =>
      authenticated<void>(sessionPath(id), { method: 'DELETE' }, signal),
  };
}

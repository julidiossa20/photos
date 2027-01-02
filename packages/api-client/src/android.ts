import type {
  AndroidReleaseFields,
  AndroidReleaseManifest,
} from '@photos/shared';
import type { createSession } from './session.js';
import type { UploadProgress } from './upload.js';

function multipart(file: Blob, fields: AndroidReleaseFields) {
  const boundary = `photos-${crypto.randomUUID()}`;
  const parts: BlobPart[] = [];
  const field = (name: string, value: string) =>
    parts.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
    );
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (Array.isArray(value))
      for (const note of value) field(name, String(note));
    else field(name, String(value));
  }
  parts.push(
    `--${boundary}\r\nContent-Disposition: form-data; name="apk"; filename="photos.apk"\r\nContent-Type: application/vnd.android.package-archive\r\n\r\n`,
    file,
    `\r\n--${boundary}--\r\n`,
  );
  return {
    body: new Blob(parts),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

/** Distribution of the Android app served by Photos. */
export function androidClient({
  authenticated,
  authenticatedUpload,
  baseUrl,
}: ReturnType<typeof createSession>) {
  return {
    /** Current release; ApiError 404 when none has been published. */
    getAndroidRelease: (signal?: AbortSignal) =>
      authenticated<AndroidReleaseManifest>('/android/release', {}, signal),
    /** Absolute URL of the current APK. */
    androidReleaseDownloadUrl: () =>
      `${baseUrl.replace(/\/+$/, '')}/android/release/apk`,
    /** Administrators only. The server computes size and SHA-256 itself. */
    publishAndroidRelease: (
      file: Blob,
      fields: AndroidReleaseFields,
      signal?: AbortSignal,
      onProgress?: UploadProgress,
    ) => {
      const { body, contentType } = multipart(file, fields);
      return authenticatedUpload<AndroidReleaseManifest>(
        '/android/releases',
        body,
        { 'Content-Type': contentType },
        signal,
        onProgress,
      );
    },
    retirePreviousAndroidReleases: (signal?: AbortSignal) =>
      authenticated<{ removed: boolean }>(
        '/android/releases/previous',
        { method: 'DELETE' },
        signal,
      ),
  };
}

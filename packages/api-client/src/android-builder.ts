import type {
  AndroidBuilderPairing,
  AndroidBuilderStatus,
  AndroidBuildJob,
  AndroidIdentity,
  AndroidIdentityExport,
  AndroidIdentityUpdate,
} from '@photos/shared';
import type { createSession } from './session.js';

/**
 * Android identity and build computer (administrators only). The helper
 * itself talks to `/android/builder/runner/*` with its own token, not
 * through here.
 */
export function androidBuilderClient({
  authenticated,
}: ReturnType<typeof createSession>) {
  return {
    /** Identity, deployed revision, helper, job in progress and history. */
    getAndroidBuilder: (signal?: AbortSignal) =>
      authenticated<AndroidBuilderStatus>('/android/builder', {}, signal),
    /** One-time code (10 minutes) for `npm run android:builder -- pair`. */
    createAndroidBuilderPairing: (signal?: AbortSignal) =>
      authenticated<AndroidBuilderPairing>(
        '/android/builder/pairing',
        { method: 'POST' },
        signal,
      ),
    /**
     * «Generar y publicar APK» (also «Reintentar»): builds the deployed
     * revision. ApiError 409 when a job is already active.
     */
    startAndroidBuild: (signal?: AbortSignal) =>
      authenticated<AndroidBuildJob>(
        '/android/builder/jobs',
        { method: 'POST' },
        signal,
      ),
    cancelAndroidBuild: (id: string, signal?: AbortSignal) =>
      authenticated<AndroidBuildJob>(
        `/android/builder/jobs/${encodeURIComponent(id)}/cancel`,
        { method: 'POST' },
        signal,
      ),
    /** Sanitized end of the helper log (ApiError 404 when none was sent). */
    getAndroidBuildLog: (id: string, signal?: AbortSignal) =>
      authenticated<string>(
        `/android/builder/jobs/${encodeURIComponent(id)}/log`,
        {},
        signal,
        undefined,
        (response) => response.text(),
      ),
    /** Revokes the helper token and cancels the job it is running. */
    revokeAndroidBuilder: (signal?: AbortSignal) =>
      authenticated<{ revoked: boolean }>(
        '/android/builder/runner',
        { method: 'DELETE' },
        signal,
      ),
    /** applicationId only before the first publication (409 afterwards). */
    updateAndroidIdentity: (
      data: AndroidIdentityUpdate,
      signal?: AbortSignal,
    ) =>
      authenticated<AndroidIdentity>(
        '/android/builder/identity',
        { method: 'PATCH', body: JSON.stringify(data) },
        signal,
      ),
    exportAndroidIdentity: (signal?: AbortSignal) =>
      authenticated<AndroidIdentityExport>(
        '/android/builder/identity/export',
        {},
        signal,
      ),
    /** ApiError 409 when a different, already published identity exists. */
    importAndroidIdentity: (
      data: AndroidIdentityExport,
      signal?: AbortSignal,
    ) =>
      authenticated<AndroidIdentity>(
        '/android/builder/identity/import',
        { method: 'POST', body: JSON.stringify(data) },
        signal,
      ),
  };
}

import type { ApplicationAccount, ApplicationId } from '@photos/shared';
import type { createSession } from './session.js';
import type { UploadProgress } from './upload.js';
export function ecosystemClient({
  authenticated,
  authenticatedUpload,
  contextualUrl,
  baseUrl,
  getFamilyContext,
}: ReturnType<typeof createSession>) {
  return {
    /** Protected document asset as a Blob (Android cannot send Bearer from <img>). */
    documentBlob: (
      id: string,
      asset: 'original' | 'bundle.zip' | `pages/${number}`,
      signal?: AbortSignal,
    ) =>
      authenticated<Blob>(
        `/documents/${encodeURIComponent(id)}/${asset}`,
        {},
        signal,
        120_000,
        (response) => response.blob(),
      ),
    homeRecipeImageBlob: (id: string, signal?: AbortSignal) =>
      authenticated<Blob>(
        `/home/recipes/${encodeURIComponent(id)}/image`,
        {},
        signal,
        60_000,
        (response) => response.blob(),
      ),
    applicationAccounts: (signal?: AbortSignal) =>
      authenticated<ApplicationAccount[]>(
        '/auth/applications/accounts',
        {},
        signal,
      ),
    setApplicationAccess: (
      userId: string,
      application: ApplicationId,
      enabled: boolean,
    ) =>
      authenticated<void>(
        `/auth/applications/accounts/${encodeURIComponent(userId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ application, enabled }),
        },
      ),
    home<T>(
      path: '' | `/${string}` | `?${string}`,
      options: RequestInit = {},
      signal?: AbortSignal,
    ) {
      return authenticated<T>(`/home${path}`, options, signal);
    },
    homeRecipeImageUrl(id: string) {
      return contextualUrl(`/home/recipes/${encodeURIComponent(id)}/image`);
    },
    homeLedgerUrl(
      month: string,
      filters: { country?: string; currency?: string } = {},
    ) {
      const familyContext = getFamilyContext();
      return `${baseUrl}/home/ledger.csv?${new URLSearchParams({ month, ...(filters.country ? { country: filters.country } : {}), ...(filters.currency ? { currency: filters.currency } : {}), ...(familyContext ? { _context: familyContext } : {}) })}`;
    },
    documents<T>(
      path: '' | `/${string}` | `?${string}`,
      options: RequestInit = {},
      signal?: AbortSignal,
      deadline = 120_000,
    ) {
      return authenticated<T>(`/documents${path}`, options, signal, deadline);
    },
    documentUrl(
      id: string,
      asset: 'original' | 'bundle.zip' | `pages/${number}`,
    ) {
      const familyContext = getFamilyContext();
      const context = familyContext
        ? `?_context=${encodeURIComponent(familyContext)}`
        : '';
      return `${baseUrl}/documents/${encodeURIComponent(id)}/${asset}${context}`;
    },
    documentUpload<T>(
      query: URLSearchParams,
      file: File,
      uploadId: string,
      signal?: AbortSignal,
      onProgress?: UploadProgress,
    ) {
      return authenticatedUpload<T>(
        `/documents/upload?${query}`,
        file,
        {
          'Content-Type': 'application/octet-stream',
          'X-Photos-Filename': encodeURIComponent(file.name),
          'X-Photos-Upload-Id': uploadId,
          'X-Photos-Size': String(file.size),
        },
        signal,
        onProgress,
      );
    },
  };
}

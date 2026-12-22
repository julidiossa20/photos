import type { ApplicationAccount, ApplicationId } from '@photos/shared';
import type { createSession } from './session.js';
export function ecosystemClient({
  authenticated,
  contextualUrl,
  baseUrl,
  getFamilyContext,
}: ReturnType<typeof createSession>) {
  return {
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
    documentUrl(id: string, asset: 'original' | `pages/${number}`) {
      const familyContext = getFamilyContext();
      const context = familyContext
        ? `?_context=${encodeURIComponent(familyContext)}`
        : '';
      return `${baseUrl}/documents/${encodeURIComponent(id)}/${asset}${context}`;
    },
  };
}

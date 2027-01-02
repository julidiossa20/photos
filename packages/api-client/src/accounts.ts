import type {
  AccountSession,
  ManagedAccount,
  PasswordChange,
  UserProfile,
} from '@photos/shared';
import type { createSession } from './session.js';
export function accountsClient({
  authenticated,
}: ReturnType<typeof createSession>) {
  return {
    me: (signal?: AbortSignal) =>
      authenticated<UserProfile>('/users/me', {}, signal),
    changePassword: (body: PasswordChange) =>
      authenticated<void>('/users/me/password', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    managedAccounts: (signal?: AbortSignal) =>
      authenticated<ManagedAccount[]>('/users/admin/accounts', {}, signal),
    resetAccountPassword: (id: string, body: PasswordChange) =>
      authenticated<void>(
        `/users/admin/accounts/${encodeURIComponent(id)}/reset`,
        { method: 'POST', body: JSON.stringify(body) },
      ),
    listSessions: (signal?: AbortSignal) =>
      authenticated<AccountSession[]>('/auth/sessions', {}, signal),
    revokeSession: (id: string) =>
      authenticated<void>(`/auth/sessions/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
      }),
  };
}

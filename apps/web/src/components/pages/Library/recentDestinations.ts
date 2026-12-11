import { useContext } from 'react';
import { SessionContext } from '../../../store/session-context';

type Destination = { id: string; name?: string };
const accounts = new Map<
  string,
  { albums: Destination[]; tags: Destination[] }
>();

export function clearRecentDestinations() {
  accounts.clear();
}

export function useDestinationAccount() {
  const session = useContext(SessionContext)?.session;
  return session?.state === 'authenticated' ? session.user.id : undefined;
}

export function recentDestinations(
  account: string | undefined,
  kind: 'albums' | 'tags',
) {
  return account ? (accounts.get(account)?.[kind] ?? []) : [];
}

export function rememberDestinations(
  account: string | undefined,
  kind: 'albums' | 'tags',
  used: Destination[],
) {
  if (!account || !used.length) return;
  const current = accounts.get(account) ?? { albums: [], tags: [] };
  const entries = new Map(
    [
      ...used,
      ...current[kind].filter(
        ({ id }) => !used.some((entry) => entry.id === id),
      ),
    ].map((entry) => [entry.id, entry]),
  );
  accounts.set(account, {
    ...current,
    [kind]: [...entries.values()].slice(0, 4),
  });
}

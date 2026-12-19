import { AccountSessions as Sessions } from '@photos/ui/AccountSessions';
import { api } from '../../services/api';

export function AccountSessions() {
  return <Sessions list={api.listSessions} revokeSession={api.revokeSession} />;
}

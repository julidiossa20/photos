import { createContext } from 'react';
import type { UserProfile } from '@photos/shared';

export type Session =
  | { state: 'loading' | 'anonymous' }
  | { state: 'error'; message: string }
  | { state: 'authenticated'; user: UserProfile };
interface SessionContextValue {
  session: Session;
  reload(): Promise<void>;
  clear(): void;
}
export const SessionContext = createContext<SessionContextValue | null>(null);

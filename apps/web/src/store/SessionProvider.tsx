import { useCallback, useEffect, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { ApiError } from '@photos/api-client';
import { api, errorMessage } from '../services/api';
import { SessionContext } from './session-context';
import type { Session } from './session-context';

export function SessionProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session>({ state: 'loading' });
  const pending = useRef<AbortController | null>(null);
  const reload = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setSession({ state: 'loading' });
    try {
      const user = await api.me(controller.signal);
      if (!controller.signal.aborted)
        setSession({ state: 'authenticated', user });
    } catch (error) {
      if (controller.signal.aborted) return;
      setSession(
        error instanceof ApiError && error.status === 401
          ? { state: 'anonymous' }
          : { state: 'error', message: errorMessage(error) },
      );
    }
  }, []);
  useEffect(() => {
    void reload();
    return () => pending.current?.abort();
  }, [reload]);
  return (
    <SessionContext.Provider
      value={{
        session,
        reload,
        clear: () => {
          pending.current?.abort();
          setSession({ state: 'anonymous' });
        },
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

import { ApiError } from '@photos/api-client';
import type { FamilyStatus, UserProfile } from '@photos/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../client';

const contextEvent = 'photos-family-context-change';

export function usePortalSession() {
  const [user, setUser] = useState<UserProfile>();
  const [family, setFamily] = useState<FamilyStatus>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const account = await api.me(signal);
      if (signal?.aborted) return;
      setUser(account);
      setError('');
      if (!account.passwordTemporary) {
        const status = await api.familyStatus(signal);
        if (signal?.aborted) return;
        api.setFamilyContext(status.contextId);
        setFamily(status);
      }
    } catch (failure) {
      if (signal?.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) {
        setUser(undefined);
        setFamily(undefined);
      } else setError(errorMessage(failure));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const request = new AbortController();
    function changed(event: StorageEvent) {
      if (event.key === contextEvent) window.location.reload();
    }
    function focus() {
      void load(request.signal);
    }
    function cached(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    void load(request.signal);
    window.addEventListener('storage', changed);
    window.addEventListener('focus', focus);
    window.addEventListener('pageshow', cached);
    return () => {
      request.abort();
      window.removeEventListener('storage', changed);
      window.removeEventListener('focus', focus);
      window.removeEventListener('pageshow', cached);
    };
  }, [load]);
  async function sessionChange(
    work: () => Promise<unknown>,
    destination = '/auth/',
  ) {
    try {
      await work();
      localStorage.setItem(
        contextEvent,
        String(performance.timeOrigin + performance.now()),
      );
      window.location.replace(destination);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }
  return { user, family, loading, error, setError, sessionChange };
}

import { ApiError } from '@photos/api-client';
import { type FamilyStatus, signInUrl } from '@photos/shared';
import { useEffect, useState } from 'react';
import { api, message } from '../client';
import { contextEvent } from '../utils/homePresentation';

function currentPath() {
  const { pathname, search, hash } = window.location;
  return pathname + search + hash;
}
export function useHomeSession(
  setSnapshot: (snapshot: undefined) => void,
  setError: (message: string) => void,
) {
  const [family, setFamily] = useState<FamilyStatus>();
  const [account, setAccount] = useState<{ id: string; name: string }>();
  const [sessionReady, setSessionReady] = useState(false);
  const [sessionAttempt, retrySession] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Retrying the session reloads the family context.
  useEffect(() => {
    const request = new AbortController();
    function reloadContext() {
      api.suspendFamilyRequests();
      setFamily(undefined);
      setAccount(undefined);
      setSnapshot(undefined);
      window.location.reload();
    }
    function storage(event: StorageEvent) {
      if (event.key === contextEvent) reloadContext();
    }
    function cached(event: PageTransitionEvent) {
      if (event.persisted) reloadContext();
    }
    function hidden(event: PageTransitionEvent) {
      if (event.persisted) document.body.hidden = true;
    }
    void Promise.all([
      api.me(request.signal),
      api.familyStatus(request.signal),
    ]).then(
      ([user, value]) => {
        if (request.signal.aborted) return;
        api.setFamilyContext(value.contextId);
        setAccount(user);
        setFamily(value);
        setSessionReady(true);
      },
      (failure) => {
        if (request.signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 401)
          window.location.replace(signInUrl(currentPath()));
        else {
          setError(message(failure));
          setSessionReady(true);
        }
      },
    );
    window.addEventListener('storage', storage);
    window.addEventListener('pageshow', cached);
    window.addEventListener('pagehide', hidden);
    return () => {
      request.abort();
      window.removeEventListener('storage', storage);
      window.removeEventListener('pageshow', cached);
      window.removeEventListener('pagehide', hidden);
    };
  }, [sessionAttempt]);
  const allowed = !!account && family?.applications?.includes('home');
  useEffect(() => {
    if (!family) return;
    const ping = () => {
      void api
        .familyStatus()
        .then((value) => {
          if (
            value.contextId !== family.contextId ||
            value.epoch !== family.epoch
          ) {
            setSnapshot(undefined);
            window.location.reload();
          }
        })
        .catch((failure) => {
          if (
            failure instanceof ApiError &&
            [401, 403, 409].includes(failure.status)
          ) {
            setSnapshot(undefined);
            window.location.replace(
              failure.status === 401 ? signInUrl(currentPath()) : '/auth/',
            );
          }
        });
    };
    const timer = setInterval(ping, 15000);
    window.addEventListener('focus', ping);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', ping);
    };
  }, [family, setSnapshot]);
  return {
    family,
    setFamily,
    account,
    allowed,
    sessionReady,
    setSessionReady,
    retrySession,
  };
}

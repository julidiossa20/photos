import { ApiError } from '@photos/api-client';
import type { FamilyStatus } from '@photos/shared';
import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Button } from '../components/core/Button';
import { Feedback } from '../components/core/Feedback';
import { FamilyContext } from '../components/pages/Library/familyState';
import { clearRecentDestinations } from '../components/pages/Library/recentDestinations';
import { useSession } from '../hooks/useSession';
import {
  api,
  errorMessage,
  familyContextEvent,
  reloadLibraryContext,
  restoreLibraryRoute,
  setEffectiveFamily,
} from '../services/api';

export function LibraryAccess() {
  const { pathname } = useLocation();
  const { reload } = useSession();
  const [status, setStatus] = useState<FamilyStatus>();
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (attempt) setError('');
    let last: FamilyStatus | undefined;
    let request: AbortController | undefined;
    function load() {
      request?.abort();
      const active = new AbortController();
      request = active;
      void api
        .familyStatus(active.signal)
        .then(async (value) => {
          if (active.signal.aborted) return;
          if (last && last.contextId !== value.contextId) {
            reloadLibrary();
            return;
          }
          if (
            last?.admin === value.admin &&
            last.epoch === value.epoch &&
            last.role === value.role &&
            last.contextId === value.contextId
          )
            return;
          clearRecentDestinations();
          api.setFamilyContext(value.contextId);
          setEffectiveFamily(value.admin);
          if (!last && !(await restoreLibraryRoute(active.signal))) {
            window.location.replace('/library');
            return;
          }
          if (active.signal.aborted) return;
          last = value;
          setStatus(value);
          setError('');
        })
        .catch((failure) => {
          if (active.signal.aborted) return;
          if (failure instanceof ApiError && failure.status === 401) {
            void reload();
            return;
          }
          last = undefined;
          clearRecentDestinations();
          setEffectiveFamily(false);
          api.setFamilyContext();
          setStatus(undefined);
          setError(errorMessage(failure));
        });
    }
    load();
    window.addEventListener('focus', load);
    function reloadLibrary() {
      request?.abort();
      setEffectiveFamily(false);
      setStatus(undefined);
      reloadLibraryContext();
    }
    function onContextChange(event: StorageEvent) {
      if (event.key === familyContextEvent) reloadLibrary();
    }
    function onPageHide(event: PageTransitionEvent) {
      if (event.persisted) document.body.hidden = true;
    }
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) reloadLibrary();
    }
    window.addEventListener('storage', onContextChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    const interval = window.setInterval(load, 15_000);
    return () => {
      request?.abort();
      window.removeEventListener('focus', load);
      window.removeEventListener('storage', onContextChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      window.clearInterval(interval);
      clearRecentDestinations();
      setEffectiveFamily(false);
      api.setFamilyContext();
    };
  }, [attempt, reload]);
  if (error)
    return (
      <main>
        <Feedback error>{error}</Feedback>
        <Button onClick={() => retry(attempt + 1)}>Reintentar</Button>
      </main>
    );
  if (!status) return <Feedback>Consultando el acceso familiar…</Feedback>;
  if (
    /^\/(?:library|dashboard)(?:\/|$)/.test(pathname) &&
    status.applications &&
    !status.applications.includes('photos')
  )
    return (
      <main>
        <Feedback>Esta cuenta no tiene acceso a Photos.</Feedback>
        <a href="/auth/">Ver las aplicaciones disponibles</a>
      </main>
    );
  return (
    <FamilyContext.Provider value={status}>
      <Outlet
        key={`${status.admin}:${status.epoch}:${status.contextId ?? ''}`}
      />
    </FamilyContext.Provider>
  );
}

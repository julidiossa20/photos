import type { FamilyStatus } from '@photos/shared';
import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Button } from '../components/core/Button';
import { Feedback } from '../components/core/Feedback';
import { FamilyContext } from '../components/pages/Library/familyState';
import { clearRecentDestinations } from '../components/pages/Library/recentDestinations';
import { api, errorMessage, setEffectiveFamily } from '../services/api';

export function LibraryAccess() {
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
      void api.familyStatus(active.signal).then(
        (value) => {
          if (active.signal.aborted) return;
          if (
            last?.admin === value.admin &&
            last.epoch === value.epoch &&
            last.role === value.role
          )
            return;
          last = value;
          clearRecentDestinations();
          setEffectiveFamily(value.admin);
          setStatus(value);
          setError('');
        },
        (failure) => {
          if (active.signal.aborted) return;
          last = undefined;
          clearRecentDestinations();
          setEffectiveFamily(false);
          setStatus(undefined);
          setError(errorMessage(failure));
        },
      );
    }
    load();
    window.addEventListener('focus', load);
    const interval = window.setInterval(load, 15_000);
    return () => {
      request?.abort();
      window.removeEventListener('focus', load);
      window.clearInterval(interval);
      clearRecentDestinations();
      setEffectiveFamily(false);
    };
  }, [attempt]);
  if (error)
    return (
      <main>
        <Feedback error>{error}</Feedback>
        <Button onClick={() => retry(attempt + 1)}>Reintentar</Button>
      </main>
    );
  if (!status) return <Feedback>Consultando el acceso familiar…</Feedback>;
  return (
    <FamilyContext.Provider value={status}>
      <Outlet key={`${status.admin}:${status.epoch}`} />
    </FamilyContext.Provider>
  );
}

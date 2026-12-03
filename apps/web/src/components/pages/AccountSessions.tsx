import type { AccountSession } from '@photos/shared';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../services/api';
import { Button } from '../core/Button';
import { Feedback } from '../core/Feedback';
import { Panel } from '../core/Panel';

export function AccountSessions() {
  const [sessions, setSessions] = useState<AccountSession[]>();
  const [error, setError] = useState('');
  const [revoking, setRevoking] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    void api
      .listSessions(request.signal)
      .then(setSessions)
      .catch((failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      });
    return () => request.abort();
  }, []);

  async function revoke(id: string) {
    setError('');
    setRevoking(true);
    try {
      await api.revokeSession(id);
      setSessions((items) => items?.filter((item) => item.id !== id));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setRevoking(false);
    }
  }

  return (
    <Panel>
      <h2>Sesiones activas</h2>
      {error && <Feedback error>{error}</Feedback>}
      {!sessions && !error && <Feedback>Cargando sesiones…</Feedback>}
      {sessions && (
        <ul>
          {sessions.map(({ id, channel, expiresAt, current }) => (
            <li key={id}>
              {channel === 'android' ? 'Android' : 'Web'}
              {current && ' · Esta sesión'}
              {' · Vence el '}
              <time dateTime={expiresAt}>
                {new Intl.DateTimeFormat('es').format(new Date(expiresAt))}
              </time>
              {!current && (
                <Button
                  variant="secondary"
                  disabled={revoking}
                  onClick={() => void revoke(id)}
                >
                  Cerrar sesión remota
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

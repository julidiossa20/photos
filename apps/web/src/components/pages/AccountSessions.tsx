import type { AccountSession } from '@photos/shared';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../services/api';
import { Button } from '../core/Button';
import { Feedback } from '../core/Feedback';
import { Icon } from '../core/Icon';
import { Panel } from '../core/Panel';
import styles from './ProfilePage.module.css';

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
      {sessions?.length === 0 && <p>No hay sesiones activas.</p>}
      {!!sessions?.length && (
        <ul className={styles.sessions}>
          {sessions.map(({ id, channel, expiresAt, current }) => (
            <li key={id} className={styles.session}>
              <span className={styles.sessionIcon}>
                <Icon name={channel === 'android' ? 'phone' : 'monitor'} />
              </span>
              <div>
                <div className={styles.sessionHeading}>
                  <strong>
                    {channel === 'android'
                      ? 'Aplicación Android'
                      : 'Navegador web'}
                  </strong>
                  {current && (
                    <span className={styles.current}>Esta sesión</span>
                  )}
                </div>
                <p>
                  Vence el{' '}
                  <time dateTime={expiresAt}>
                    {new Intl.DateTimeFormat('es', {
                      dateStyle: 'medium',
                    }).format(new Date(expiresAt))}
                  </time>
                </p>
              </div>
              {!current && (
                <Button
                  variant="secondary"
                  disabled={revoking}
                  onClick={() => void revoke(id)}
                >
                  {revoking ? 'Cerrando…' : 'Cerrar sesión remota'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

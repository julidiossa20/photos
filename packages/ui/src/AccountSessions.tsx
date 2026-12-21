import type { AccountSession } from '@photos/shared';
import { useEffect, useState } from 'react';
import styles from './Account.module.css';
import { Button } from './Button';
import { Feedback } from './Feedback';
import { Icon } from './Icon';
import { Panel } from './Panel';

export function AccountSessions({
  list,
  revokeSession,
}: {
  list(signal: AbortSignal): Promise<AccountSession[]>;
  revokeSession(id: string): Promise<void>;
}) {
  const [sessions, setSessions] = useState<AccountSession[]>();
  const [error, setError] = useState('');
  const [revoking, setRevoking] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    void list(request.signal)
      .then(setSessions)
      .catch((failure) => {
        if (!request.signal.aborted)
          setError(
            failure instanceof Error
              ? failure.message
              : 'La operación no pudo completarse.',
          );
      });
    return () => request.abort();
  }, [list]);

  async function revoke(id: string) {
    setError('');
    setRevoking(true);
    try {
      await revokeSession(id);
      setSessions((items) => items?.filter((item) => item.id !== id));
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'La operación no pudo completarse.',
      );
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

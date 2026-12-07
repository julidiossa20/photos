import type { ManagedAccount } from '@photos/shared';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../services/api';
import { Feedback } from '../core/Feedback';
import { Panel } from '../core/Panel';
import { PasswordChangeForm } from './PasswordChangeForm';
import styles from './ProfilePage.module.css';

export function FamilyAccounts() {
  const [accounts, setAccounts] = useState<ManagedAccount[]>();
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    void api
      .managedAccounts(request.signal)
      .then(setAccounts)
      .catch((failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      });
    return () => request.abort();
  }, []);
  return (
    <Panel>
      <h2>Cuentas familiares</h2>
      {error && <Feedback error>{error}</Feedback>}
      {!accounts && !error && <Feedback>Cargando cuentas…</Feedback>}
      {accounts?.length === 0 && (
        <Feedback>Aún no hay cuentas familiares.</Feedback>
      )}
      {!!accounts?.length && (
        <>
          <label className={styles.field}>
            Cuenta que quieres recuperar
            <select
              value={selected}
              onChange={(event) => setSelected(event.currentTarget.value)}
            >
              <option value="">Elige una cuenta</option>
              {accounts.map(({ id, name, email }) => (
                <option key={id} value={id}>
                  {name} · {email}
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <div className={styles.accountRecovery}>
              <p>
                Al restablecer la contraseña se cierran las sesiones de esa
                cuenta. Comparte la contraseña temporal en privado para que la
                persona elija la suya desde Perfil.
              </p>
              <PasswordChangeForm
                key={selected}
                managed
                onChange={(body) => api.resetAccountPassword(selected, body)}
              />
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

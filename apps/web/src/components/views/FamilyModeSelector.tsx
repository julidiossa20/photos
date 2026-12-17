import { useState } from 'react';
import { changeLibraryMode, errorMessage } from '../../services/api';
import { useFamilyStatus } from '../pages/Library/familyState';
import styles from './LibraryLayout.module.css';
import { RepresentFamilyUser } from './RepresentFamilyUser';

export function FamilyModeSelector() {
  const status = useFamilyStatus();
  const [changingMode, setChangingMode] = useState(false);
  const [modeError, setModeError] = useState('');
  const [chooseUser, setChooseUser] = useState(false);
  function changeMode(admin: boolean, userId?: string) {
    setChangingMode(true);
    setModeError('');
    void changeLibraryMode(admin, userId).catch((failure) => {
      setModeError(errorMessage(failure));
      setChangingMode(false);
    });
  }
  return (
    <>
      {(status?.canSwitch ?? status?.role === 'administrator') && (
        <select
          className={styles.accessMode}
          aria-label="Modo de acceso"
          title={
            status?.represented ? `Como ${status.represented.name}` : undefined
          }
          value={
            status?.represented
              ? 'represented'
              : status?.admin
                ? 'admin'
                : 'profile'
          }
          disabled={changingMode}
          onChange={(event) => {
            const mode = event.currentTarget.value;
            if (mode === 'choose') {
              setModeError('');
              setChooseUser(true);
            } else changeMode(mode === 'admin');
          }}
        >
          <option value="profile">Mi perfil</option>
          <option value="admin">Administrador</option>
          {status?.represented && (
            <option value="represented" disabled>
              Como {status.represented.name}
            </option>
          )}
          <option value="choose">Acceder como otra persona…</option>
        </select>
      )}
      {modeError && !chooseUser && (
        <span className={styles.modeError} role="alert">
          {modeError}
        </span>
      )}
      {chooseUser && (
        <RepresentFamilyUser
          onClose={() => {
            setChooseUser(false);
            setModeError('');
          }}
          onSelect={(id) => changeMode(false, id)}
          busy={changingMode}
          error={modeError}
        />
      )}
    </>
  );
}

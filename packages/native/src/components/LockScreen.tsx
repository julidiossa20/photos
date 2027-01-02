import { Button } from '@photos/ui/Button';
import { useCallback, useEffect, useRef, useState } from 'react';
import { nativeErrorCode } from '../plugins/core';
import { SecureSession } from '../plugins/secureSession';
import styles from './native.module.css';

/**
 * Covers the module while the native biometric lock is active. Native code
 * decides when the app is locked (start and after 5 minutes in background).
 */
export function LockScreen({ logout }: { logout(): Promise<void> }) {
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const prompted = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const unlock = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const { unlocked } = await SecureSession.unlock({
        reason: 'Desbloquea Photos',
      });
      if (unlocked) setLocked(false);
    } catch (failure) {
      if (nativeErrorCode(failure) !== 'cancelled')
        setError(
          'No se pudo comprobar tu identidad. Vuelve a intentarlo o cierra la sesión.',
        );
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    function check() {
      if (document.visibilityState !== 'visible') return;
      void SecureSession.getLockState().then(
        (state) => {
          if (!active) return;
          setLocked(state.locked);
          if (!state.locked) prompted.current = false;
        },
        () => undefined,
      );
    }
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  useEffect(() => {
    if (!locked) return;
    heading.current?.focus();
    if (prompted.current) return;
    prompted.current = true;
    void unlock();
  }, [locked, unlock]);

  if (!locked) return null;
  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-labelledby="native-lock-title"
    >
      <div className={styles.overlayCard}>
        <h1 id="native-lock-title" ref={heading} tabIndex={-1}>
          Photos está bloqueada
        </h1>
        <p>
          Usa tu huella, tu rostro o el bloqueo de pantalla del teléfono para
          continuar.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className={styles.actions}>
          <Button disabled={busy} onClick={() => void unlock()}>
            {busy ? 'Esperando…' : 'Desbloquear'}
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              void logout().finally(() => window.location.replace('/auth/'))
            }
          >
            Cerrar sesión
          </Button>
        </div>
      </div>
    </div>
  );
}

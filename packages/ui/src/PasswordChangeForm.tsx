import { changePasswordSchema, type PasswordChange } from '@photos/shared';
import { type FormEvent, useId, useState } from 'react';
import styles from './Account.module.css';
import { Button } from './Button';
import { Feedback } from './Feedback';
import { InputField } from './InputField';

export function PasswordChangeForm({
  managed = false,
  minimum = 4,
  onChange,
  onSuccess,
}: {
  managed?: boolean;
  minimum?: number;
  onChange: (body: PasswordChange) => Promise<void>;
  onSuccess?: () => void;
}) {
  const [showPasswords, setShowPasswords] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const errorId = useId();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    setSaved(false);
    const parsed = changePasswordSchema.safeParse({
      currentPassword: data.get('currentPassword'),
      newPassword: data.get('newPassword'),
    });
    if (
      !parsed.success ||
      parsed.data.newPassword.length < minimum ||
      parsed.data.newPassword !== data.get('confirmation')
    ) {
      setError(
        `Comprueba que la nueva contraseña tenga al menos ${minimum} caracteres y que coincida con la confirmación.`,
      );
      return;
    }
    setBusy(true);
    try {
      await onChange(parsed.data);
      form.reset();
      setSaved(true);
      onSuccess?.();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'La operación no pudo completarse.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className={styles.form}
      aria-busy={busy}
      onSubmit={(event) => void submit(event)}
    >
      <InputField
        name="currentPassword"
        label={managed ? 'Tu contraseña de administrador' : 'Contraseña actual'}
        autoComplete="current-password"
        type={showPasswords ? 'text' : 'password'}
        aria-describedby={error ? errorId : undefined}
        maxLength={128}
        disabled={busy}
        required
      />
      <InputField
        name="newPassword"
        label={
          managed ? 'Contraseña temporal de la cuenta' : 'Nueva contraseña'
        }
        autoComplete="new-password"
        type={showPasswords ? 'text' : 'password'}
        aria-describedby={error ? errorId : undefined}
        minLength={minimum}
        maxLength={128}
        disabled={busy}
        hint={`Usa al menos ${minimum} caracteres.`}
        required
      />
      <InputField
        name="confirmation"
        label={
          managed
            ? 'Confirmar contraseña temporal'
            : 'Confirmar nueva contraseña'
        }
        autoComplete="new-password"
        type={showPasswords ? 'text' : 'password'}
        aria-describedby={error ? errorId : undefined}
        minLength={minimum}
        maxLength={128}
        disabled={busy}
        required
      />
      <label className={styles.togglePassword}>
        <input
          type="checkbox"
          checked={showPasswords}
          onChange={(event) => setShowPasswords(event.currentTarget.checked)}
        />
        Mostrar contraseñas
      </label>
      {error && (
        <Feedback id={errorId} error>
          {error}
        </Feedback>
      )}
      {saved && (
        <Feedback>
          Contraseña guardada. Se cerraron las sesiones de la cuenta.
        </Feedback>
      )}
      <div className={styles.formActions}>
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy
            ? 'Guardando…'
            : managed
              ? 'Restablecer contraseña'
              : 'Cambiar contraseña'}
        </Button>
      </div>
    </form>
  );
}

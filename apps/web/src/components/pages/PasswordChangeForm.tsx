import { changePasswordSchema, type PasswordChange } from '@photos/shared';
import { type FormEvent, useState } from 'react';
import { errorMessage } from '../../services/api';
import { Button } from '../core/Button';
import { Feedback } from '../core/Feedback';
import { InputField } from '../core/InputField';
import styles from './ProfilePage.module.css';

export function PasswordChangeForm({
  managed = false,
  onChange,
  onSuccess,
}: {
  managed?: boolean;
  onChange: (body: PasswordChange) => Promise<void>;
  onSuccess?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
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
      parsed.data.newPassword !== data.get('confirmation')
    ) {
      setError(
        'Comprueba que la nueva contraseña tenga al menos 12 caracteres y que coincida con la confirmación.',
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
      setError(errorMessage(failure));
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
        type="password"
        maxLength={128}
        required
      />
      <InputField
        name="newPassword"
        label={
          managed ? 'Contraseña temporal de la cuenta' : 'Nueva contraseña'
        }
        autoComplete="new-password"
        type="password"
        minLength={12}
        maxLength={128}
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
        type="password"
        minLength={12}
        maxLength={128}
        required
      />
      {error && <Feedback error>{error}</Feedback>}
      {saved && (
        <Feedback>
          Contraseña guardada. Se cerraron las sesiones de la cuenta.
        </Feedback>
      )}
      <Button disabled={busy}>
        {managed ? 'Restablecer contraseña' : 'Cambiar contraseña'}
      </Button>
    </form>
  );
}

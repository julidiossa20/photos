import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { loginSchema, registerSchema } from '@photos/shared';
import { useSession } from '../../../hooks/useSession';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { InputField } from '../../core/InputField';
import { Panel } from '../../core/Panel';
import styles from './AuthForm.module.css';

export function AuthForm({
  registering = false,
  registered = false,
}: {
  registering?: boolean;
  registered?: boolean;
}) {
  const { session, reload } = useSession();
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const submissionPending = useRef(false);
  const navigate = useNavigate();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionPending.current) return;
    setError('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    submissionPending.current = true;
    setSending(true);
    try {
      if (registering) {
        const parsed = registerSchema.safeParse(values);
        if (!parsed.success) {
          setError(
            'Revisa el nombre, el correo y la longitud de la contraseña.',
          );
          return;
        }
        await api.register(parsed.data);
        navigate('/login', { state: { registered: true }, replace: true });
      } else {
        const parsed = loginSchema.safeParse(values);
        if (!parsed.success) {
          setError('Revisa el correo y la contraseña.');
          return;
        }
        await api.login(parsed.data);
        await reload();
        navigate('/dashboard', { replace: true });
      }
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      submissionPending.current = false;
      setSending(false);
    }
  }

  if (session.state === 'authenticated')
    return <Navigate to="/dashboard" replace />;
  return (
    <Panel className={styles.card}>
      <h1>{registering ? 'Crea tu cuenta' : 'Inicia sesión'}</h1>
      <p>
        {registering
          ? 'Accede a tu espacio personal desde la web o Android.'
          : 'Entra para ver tu panel y consultar tu perfil.'}
      </p>
      {!registering && registered && (
        <p role="status">
          Solicitud de registro procesada. Ya puedes intentar iniciar sesión.
        </p>
      )}
      <form onSubmit={submit} aria-busy={sending}>
        {registering && (
          <InputField
            label="Nombre"
            name="name"
            autoComplete="name"
            required
            minLength={2}
            maxLength={80}
          />
        )}
        <InputField
          label="Correo electrónico"
          name="email"
          type="email"
          autoComplete="username"
          required
          maxLength={254}
        />
        <InputField
          label="Contraseña"
          name="password"
          type="password"
          required
          minLength={registering ? 12 : 1}
          maxLength={128}
          autoComplete={registering ? 'new-password' : 'current-password'}
          hint={registering ? 'Usa al menos 12 caracteres.' : undefined}
        />
        {error && <p role="alert">{error}</p>}
        <Button disabled={sending}>
          {sending ? 'Procesando…' : registering ? 'Crear cuenta' : 'Entrar'}
        </Button>
      </form>
      <p>
        {registering ? '¿Ya tienes una cuenta?' : '¿Primera vez aquí?'}{' '}
        <Link to={registering ? '/login' : '/register'}>
          {registering ? 'Inicia sesión' : 'Crea una cuenta'}
        </Link>
      </p>
    </Panel>
  );
}

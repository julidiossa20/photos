import { ApiError } from '@photos/api-client';
import {
  loginSchema,
  registerSchema,
  returnApplication,
  safeReturnPath,
} from '@photos/shared';
import type { FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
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
  const [showPassword, setShowPassword] = useState(false);
  const submissionPending = useRef(false);
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const documents = query.get('app') === 'documents';
  const { state } = useLocation();
  const from = safeReturnPath(state?.from);
  const destination =
    from && returnApplication(from) === 'photos' ? from : '/library';
  useEffect(() => {
    if (
      documents &&
      session.state === 'authenticated' &&
      !session.user.passwordTemporary
    )
      window.location.replace('/documents/');
  }, [documents, session]);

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
        const { email, password } = parsed.data;
        try {
          await api.login({ email, password });
        } catch (problem) {
          if (
            problem instanceof ApiError &&
            problem.code === 'ACCOUNT_INACTIVE'
          ) {
            navigate('/login', { replace: true, state: { registered: true } });
            return;
          }
          if (problem instanceof ApiError && problem.status === 401) {
            setError(
              'No pudimos iniciar sesión con esos datos. Si ya tenías una cuenta, entra con tu contraseña anterior. Crear una cuenta no cambia una contraseña existente.',
            );
            return;
          }
          throw problem;
        }
        await reload();
        if (!documents) navigate(destination, { replace: true });
      } else {
        const parsed = loginSchema.safeParse(values);
        if (!parsed.success) {
          setError('Revisa el correo y la contraseña.');
          return;
        }
        await api.login(parsed.data);
        await reload();
        if (!documents) navigate(destination, { replace: true });
      }
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      submissionPending.current = false;
      setSending(false);
    }
  }

  if (session.state === 'authenticated')
    return documents && !session.user.passwordTemporary ? (
      <p role="status">Abriendo Documents…</p>
    ) : (
      <Navigate to={destination} replace />
    );
  return (
    <Panel className={styles.card}>
      <h1>{registering ? 'Crea tu cuenta' : 'Inicia sesión'}</h1>
      <p>
        {registering
          ? 'Solicita una cuenta para acceder a las fotografías familiares.'
          : 'Entra para ver tus fotografías.'}
      </p>
      {!registering && registered && (
        <p role="status">
          Solicitud recibida. Si es una cuenta nueva, espera a que la
          administración la apruebe antes de iniciar sesión.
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
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          maxLength={254}
        />
        <InputField
          label="Contraseña"
          name="password"
          type={showPassword ? 'text' : 'password'}
          required
          minLength={registering ? 4 : 1}
          maxLength={128}
          autoComplete={registering ? 'new-password' : 'current-password'}
          hint={
            registering
              ? 'Usa al menos 4 caracteres. La cuenta administradora requiere 12.'
              : undefined
          }
        />
        <button
          type="button"
          className={styles.togglePassword}
          aria-pressed={showPassword}
          onClick={() => setShowPassword(!showPassword)}
        >
          Mostrar contraseña
        </button>
        {error && <p role="alert">{error}</p>}
        <Button disabled={sending} aria-busy={sending}>
          {sending ? 'Procesando…' : registering ? 'Crear cuenta' : 'Entrar'}
        </Button>
      </form>
      {!registering && (
        <details>
          <summary>¿Olvidaste tu contraseña?</summary>
          <p>
            La persona que administra este servidor de Photos puede
            restablecerla. Cuando cambie, inicia sesión con la nueva contraseña.
          </p>
        </details>
      )}
      <p>
        {registering ? '¿Ya tienes una cuenta?' : '¿Primera vez aquí?'}{' '}
        <Link to={registering ? '/login' : '/register'}>
          {registering ? 'Inicia sesión' : 'Crea una cuenta'}
        </Link>
      </p>
    </Panel>
  );
}

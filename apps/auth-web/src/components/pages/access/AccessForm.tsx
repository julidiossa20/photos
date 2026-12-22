import { ApiError } from '@photos/api-client';
import { formIssues, loginSchema, registerSchema } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { showFieldErrors } from '@photos/ui/formFeedback';
import { InputField } from '@photos/ui/InputField';
import { Panel } from '@photos/ui/Panel';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../client';

export function AccessForm({
  register,
  complete,
}: {
  register: boolean;
  complete(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [show, setShow] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setError('');
    setNotice('');
    setFieldErrors({});
    setBusy(true);
    try {
      if (register) {
        const parsed = registerSchema.safeParse(values);
        if (!parsed.success) {
          setFieldErrors(
            showFieldErrors(form, formIssues(parsed.error.issues)),
          );
          return;
        }
        const credentials = parsed.data;
        await api.register(credentials);
        try {
          await api.login({
            email: credentials.email,
            password: credentials.password,
          });
        } catch (failure) {
          if (
            failure instanceof ApiError &&
            ['ACCOUNT_INACTIVE', 'UNAUTHORIZED'].includes(failure.code)
          ) {
            setNotice(
              'Solicitud recibida. Cuando se apruebe, podrás iniciar sesión.',
            );
            return;
          }
          throw failure;
        }
      } else {
        const parsed = loginSchema.safeParse(values);
        if (!parsed.success) {
          setFieldErrors(
            showFieldErrors(form, formIssues(parsed.error.issues)),
          );
          return;
        }
        await api.login(parsed.data);
      }
      complete();
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : 'Revisa los datos de acceso.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-welcome">
      <img
        className="auth-welcome-image"
        src="/auth/covers/photos.jpg"
        alt=""
      />
      <Panel className="auth-entry">
        <h1>{register ? 'Solicitar una cuenta' : 'Iniciar sesión'}</h1>
        <form className="auth-fields" onSubmit={(event) => void submit(event)}>
          {register && (
            <InputField
              name="name"
              label="Nombre"
              error={fieldErrors.name}
              required
              minLength={2}
              maxLength={80}
              autoComplete="name"
            />
          )}
          <InputField
            name="email"
            label="Correo electrónico"
            error={fieldErrors.email}
            type="email"
            autoComplete="username"
            required
          />
          <InputField
            name="password"
            label="Contraseña"
            error={fieldErrors.password}
            type={show ? 'text' : 'password'}
            required
            maxLength={128}
            minLength={register ? 4 : 1}
            autoComplete={register ? 'new-password' : 'current-password'}
          />
          <label className="auth-check">
            <input
              type="checkbox"
              checked={show}
              onChange={(event) => setShow(event.currentTarget.checked)}
            />{' '}
            Mostrar contraseña
          </label>
          {error && <Feedback error>{error}</Feedback>}
          {notice && <Feedback>{notice}</Feedback>}
          <Button disabled={busy}>
            {register ? 'Enviar solicitud' : 'Entrar'}
          </Button>
        </form>
        <Link to={register ? '/' : '/?view=register'}>
          {register ? 'Volver a iniciar sesión' : 'Solicitar acceso'}
        </Link>
        {!register && (
          <details>
            <summary>¿Olvidaste tu contraseña?</summary>
            <p>
              Pide a la persona administradora que prepare una contraseña
              temporal para tu cuenta.
            </p>
          </details>
        )}
      </Panel>
    </div>
  );
}

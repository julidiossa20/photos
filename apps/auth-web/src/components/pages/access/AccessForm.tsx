import { ApiError } from '@photos/api-client';
import { formIssues, loginSchema, registerSchema } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { showFieldErrors } from '@photos/ui/formFeedback';
import { Icon } from '@photos/ui/Icon';
import { InputField } from '@photos/ui/InputField';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../client';
import type { AccessIdentity } from './accessIdentity';

export function AccessForm({
  register,
  identity,
  returnPath,
  problem,
  complete,
  extra,
}: {
  register: boolean;
  identity: AccessIdentity;
  returnPath?: string;
  problem?: string;
  complete(): void;
  /** Shown below the sign-in card (server or Android download). */
  extra?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [show, setShow] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const id = useId();
  const passwordId = `${id}-password`;
  const passwordHint = `${id}-password-hint`;
  const passwordError = `${id}-password-error`;
  const switchView = (view?: 'register') => {
    const query = new URLSearchParams();
    if (view) query.set('view', view);
    if (returnPath) query.set('return', returnPath);
    const search = query.toString();
    return search ? `/?${search}` : '/';
  };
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
  const described = [
    register ? passwordHint : undefined,
    fieldErrors.password ? passwordError : undefined,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <main className="auth-signin" data-application={identity.id}>
      <div className="auth-signin-card">
        <figure className="auth-signin-visual">
          <img
            src={identity.image}
            alt=""
            width={960}
            height={640}
            loading="lazy"
            decoding="async"
            style={{ objectPosition: identity.imagePosition }}
          />
          <figcaption>{identity.description}</figcaption>
        </figure>
        <section className="auth-signin-panel" aria-labelledby={`${id}-title`}>
          <p className="auth-signin-brand">
            <span className="portal-mark">
              <Icon name={identity.icon} />
            </span>
            {identity.name}
          </p>
          <h1 id={`${id}-title`}>
            {register ? 'Solicitar una cuenta' : 'Iniciar sesión'}
          </h1>
          <p className="auth-signin-lead">{identity.title}</p>
          {problem && <Feedback error>{problem}</Feedback>}
          <form
            className="auth-fields"
            aria-busy={busy}
            onSubmit={(event) => void submit(event)}
          >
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
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              maxLength={254}
            />
            <div className="auth-password">
              <label htmlFor={passwordId}>Contraseña</label>
              <div className="auth-password-control">
                <input
                  id={passwordId}
                  name="password"
                  type={show ? 'text' : 'password'}
                  required
                  maxLength={128}
                  minLength={register ? 4 : 1}
                  autoComplete={register ? 'new-password' : 'current-password'}
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={fieldErrors.password ? true : undefined}
                  aria-describedby={described || undefined}
                />
                <button
                  type="button"
                  className="auth-password-toggle"
                  aria-label="Mostrar contraseña"
                  aria-pressed={show}
                  aria-controls={passwordId}
                  onClick={() => setShow(!show)}
                >
                  <Icon name={show ? 'eyeOff' : 'eye'} />
                </button>
              </div>
              {register && (
                <small id={passwordHint}>
                  Usa al menos 4 caracteres. La cuenta administradora requiere
                  12.
                </small>
              )}
              {fieldErrors.password && (
                <small id={passwordError} className="auth-field-error">
                  {fieldErrors.password}
                </small>
              )}
            </div>
            {error && <Feedback error>{error}</Feedback>}
            {notice && <Feedback>{notice}</Feedback>}
            <Button disabled={busy}>
              {busy
                ? register
                  ? 'Enviando solicitud…'
                  : 'Entrando…'
                : register
                  ? 'Enviar solicitud'
                  : 'Iniciar sesión'}
            </Button>
          </form>
          {!register && (
            <details className="auth-signin-help">
              <summary>¿Olvidaste tu contraseña?</summary>
              <p>
                Pide a la persona administradora que prepare una contraseña
                temporal para tu cuenta.
              </p>
            </details>
          )}
          <p className="auth-signin-switch">
            {register ? '¿Ya tienes cuenta?' : '¿Aún no tienes cuenta?'}{' '}
            <Link to={switchView(register ? undefined : 'register')}>
              {register ? 'Iniciar sesión' : 'Solicitar acceso'}
            </Link>
          </p>
        </section>
      </div>
      {extra}
    </main>
  );
}

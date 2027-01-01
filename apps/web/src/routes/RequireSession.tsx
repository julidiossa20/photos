import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '../components/core/Button';
import { Feedback } from '../components/core/Feedback';
import { Panel } from '../components/core/Panel';
import { PasswordChangeForm } from '../components/pages/PasswordChangeForm';
import { AuthLayout } from '../components/views/AuthLayout';
import { useSession } from '../hooks/useSession';
import { android, api } from '../services/api';
import { CentralSignIn } from './CentralSignIn';

export function RequireSession() {
  const { session, reload, clear } = useSession();
  const navigate = useNavigate();
  const { pathname, search, hash } = useLocation();
  const from = pathname === '/' ? '/library' : pathname + search + hash;
  if (session.state === 'authenticated' && session.user.passwordTemporary)
    return (
      <AuthLayout>
        <Panel>
          <h1>Cambia tu contraseña temporal</h1>
          <p>
            Escribe la contraseña temporal en el campo Contraseña actual y elige
            una nueva. Después, vuelve a iniciar sesión con la nueva.
          </p>
          <PasswordChangeForm
            minimum={
              session.user.administratorPasswordRequired ||
              session.user.role === 'ADMIN'
                ? 12
                : 4
            }
            onChange={api.changePassword}
            onSuccess={() => {
              clear();
              navigate('/login', { replace: true });
            }}
          />
        </Panel>
      </AuthLayout>
    );
  if (session.state === 'loading')
    return <Feedback>Comprobando sesión…</Feedback>;
  if (session.state === 'error')
    return (
      <section>
        <h1>Tu sesión</h1>
        <p role="alert">{session.message}</p>
        <Button onClick={() => void reload()}>Reintentar</Button>
      </section>
    );
  return session.state === 'authenticated' ? (
    <Outlet />
  ) : android ? (
    <Navigate to="/login" replace state={{ from }} />
  ) : (
    <CentralSignIn returnTo={from} />
  );
}

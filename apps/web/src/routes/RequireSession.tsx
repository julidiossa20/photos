import { Navigate, Outlet, useNavigate } from 'react-router-dom';
import { Button } from '../components/core/Button';
import { Feedback } from '../components/core/Feedback';
import { useSession } from '../hooks/useSession';
import { api } from '../services/api';
import { PasswordChangeForm } from '../components/pages/PasswordChangeForm';

export function RequireSession() {
  const { session, reload, clear } = useSession();
  const navigate = useNavigate();
  if (session.state === 'authenticated' && session.user.passwordTemporary)
    return (
      <main>
        <h1>Cambia tu contraseña temporal</h1>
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
      </main>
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
  ) : (
    <Navigate to="/login" replace />
  );
}

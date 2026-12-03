import { Navigate, Outlet } from 'react-router-dom';
import { Button } from '../components/core/Button';
import { Feedback } from '../components/core/Feedback';
import { useSession } from '../hooks/useSession';

export function RequireSession() {
  const { session, reload } = useSession();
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

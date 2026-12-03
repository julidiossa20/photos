import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAndroidBackButton } from '../../hooks/useAndroidBackButton';
import { useSession } from '../../hooks/useSession';
import { api, errorMessage } from '../../services/api';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import styles from './SiteLayout.module.css';

export function SiteLayout() {
  const { session, clear } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const main = useRef<HTMLElement>(null);
  const previous = useRef(location.pathname);
  const [loggingOut, setLoggingOut] = useState(false);
  const logoutPending = useRef(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (previous.current !== location.pathname) main.current?.focus();
    previous.current = location.pathname;
  }, [location.pathname]);

  useAndroidBackButton(location.pathname);

  async function logout() {
    if (logoutPending.current) return;
    logoutPending.current = true;
    setLoggingOut(true);
    setError('');
    try {
      await api.logout();
      clear();
      navigate('/', { replace: true });
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      logoutPending.current = false;
      setLoggingOut(false);
    }
  }
  return (
    <>
      <a className={styles.skip} href="#content">
        Saltar al contenido
      </a>
      <SiteHeader
        authenticated={session.state === 'authenticated'}
        loggingOut={loggingOut}
        onLogout={logout}
      />
      <main
        className={`shell ${styles.content}`}
        ref={main}
        id="content"
        tabIndex={-1}
      >
        {error && <p role="alert">{error}</p>}
        <Outlet />
      </main>
      <SiteFooter />
    </>
  );
}

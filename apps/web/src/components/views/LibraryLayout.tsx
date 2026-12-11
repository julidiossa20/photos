import { useEffect, useRef, useState } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAndroidBackButton } from '../../hooks/useAndroidBackButton';
import { useSession } from '../../hooks/useSession';
import {
  api,
  canManageLibrary,
  errorMessage,
  libraryRouteAllowed,
} from '../../services/api';
import { Feedback } from '../core/Feedback';
import styles from './LibraryLayout.module.css';
import { LibraryNavigation } from './LibraryNavigation';
import { LibraryTopbar } from './LibraryTopbar';
import site from './SiteLayout.module.css';

export function LibraryLayout() {
  const { session, clear } = useSession();
  const mayManage = canManageLibrary();
  const navigate = useNavigate();
  const location = useLocation();
  const main = useRef<HTMLElement>(null);
  const previous = useRef(location.pathname);
  const [collapsed, setCollapsed] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState('');
  const [bytes, setBytes] = useState<number>();
  useAndroidBackButton(location.pathname);
  useEffect(() => {
    if (previous.current !== location.pathname)
      main.current?.focus({ preventScroll: true });
    previous.current = location.pathname;
    if (location.hash)
      document.getElementById(location.hash.slice(1))?.scrollIntoView?.();
  }, [location.pathname, location.hash]);
  useEffect(() => {
    if (!mayManage) return;
    const active = new AbortController();
    void api
      .mediaManagement(active.signal)
      .then(({ bytes }) => {
        if (!active.signal.aborted) setBytes(bytes);
      })
      .catch(() => undefined);
    return () => active.abort();
  }, [mayManage]);
  if (session.state !== 'authenticated') return null;
  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setError('');
    try {
      await api.logout();
      clear();
      navigate('/', { replace: true });
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setLoggingOut(false);
    }
  }
  return (
    <div className={styles.layout} data-collapsed={collapsed}>
      <a className={site.skip} href="#content">
        Saltar al contenido
      </a>
      <LibraryTopbar
        name={session.user.name}
        collapsed={collapsed}
        onToggle={() => setCollapsed(!collapsed)}
        loggingOut={loggingOut}
        onLogout={() => void logout()}
      />
      <LibraryNavigation
        bytes={mayManage ? bytes : undefined}
        admin={mayManage}
      />
      <main id="content" className={styles.main} tabIndex={-1} ref={main}>
        {error && <Feedback error>{error}</Feedback>}
        {!libraryRouteAllowed(location.pathname, location.search) ? (
          <Navigate to="/library" replace />
        ) : (
          <Outlet />
        )}
      </main>
    </div>
  );
}

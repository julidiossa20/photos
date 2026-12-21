import { Link, NavLink } from 'react-router-dom';
import { android } from '../../services/api';
import { Button, ButtonLink } from '../core/Button';
import styles from './SiteHeader.module.css';

interface SiteHeaderProps {
  authenticated: boolean;
  loggingOut: boolean;
  onLogout(): void;
}

export function SiteHeader({
  authenticated,
  loggingOut,
  onLogout,
}: SiteHeaderProps) {
  return (
    <header className={styles['site-header']}>
      <div className={`shell ${styles['header-inner']}`}>
        <Link className={styles.brand} to="/">
          <img src="/photos.svg" width="30" height="30" alt="" />
          Photos
        </Link>
        <nav className={styles.navigation} aria-label="Navegación principal">
          {authenticated ? (
            <>
              {android ? (
                <NavLink to="/dashboard">Panel</NavLink>
              ) : (
                <a href="/auth/">Aplicaciones</a>
              )}
              <NavLink to="/library">Biblioteca</NavLink>
              {android ? (
                <NavLink to="/profile">Perfil</NavLink>
              ) : (
                <a href="/auth/?view=profile&return=photos">Perfil</a>
              )}
              <Button
                type="button"
                variant="subtle"
                disabled={loggingOut}
                onClick={onLogout}
              >
                {loggingOut ? 'Cerrando…' : 'Cerrar sesión'}
              </Button>
            </>
          ) : android ? (
            <>
              <NavLink to="/login">Iniciar sesión</NavLink>
              <ButtonLink variant="compact" to="/register">
                Crear cuenta
              </ButtonLink>
            </>
          ) : (
            <>
              <a href="/auth/">Iniciar sesión</a>
              <a href="/auth/?view=register">Crear cuenta</a>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

import { type FormEvent, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { changeLibraryMode, errorMessage } from '../../services/api';
import { Avatar } from '../core/Avatar';
import { Button, ButtonLink } from '../core/Button';
import { Icon } from '../core/Icon';
import { IconButton } from '../core/IconButton';
import { useFamilyStatus } from '../pages/Library/familyState';
import { Brand } from './Brand';
import styles from './LibraryLayout.module.css';

function Appearance() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('photos-theme') ?? 'system';
    } catch {
      return 'system';
    }
  });
  return (
    <label className={styles.theme}>
      Apariencia
      <select
        value={theme}
        onChange={(event) => {
          const value = event.currentTarget.value;
          setTheme(value);
          try {
            localStorage.setItem('photos-theme', value);
            window.dispatchEvent(new Event('photos-theme-change'));
          } catch {
            document.documentElement.dataset.theme =
              value === 'system'
                ? matchMedia('(prefers-color-scheme: dark)').matches
                  ? 'dark'
                  : 'light'
                : value;
          }
        }}
      >
        <option value="system">Sistema</option>
        <option value="light">Claro</option>
        <option value="dark">Oscuro</option>
      </select>
    </label>
  );
}

export function LibraryTopbar({
  name,
  collapsed,
  onToggle,
  loggingOut,
  onLogout,
}: {
  name: string;
  collapsed: boolean;
  onToggle(): void;
  loggingOut: boolean;
  onLogout(): void;
}) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const status = useFamilyStatus();
  const [changingMode, setChangingMode] = useState(false);
  const [modeError, setModeError] = useState('');
  const query = new URLSearchParams(search);
  function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = String(
      new FormData(event.currentTarget).get('q') ?? '',
    ).trim();
    const params = new URLSearchParams({ search: '1' });
    if (text) params.set('q', text);
    navigate(`/library?${params}`);
  }
  return (
    <header className={styles.topbar}>
      <div className={styles.topStart}>
        <IconButton
          className={styles.toggleSidebar}
          icon="menu"
          label={collapsed ? 'Expandir menú lateral' : 'Contraer menú lateral'}
          aria-expanded={!collapsed}
          onClick={onToggle}
        />
        <Brand to="/library" />
      </div>
      <div className={styles.searchRegion}>
        {/* biome-ignore lint/a11y/useSemanticElements: Keep the search landmark in WebViews without support for the search element. */}
        <form role="search" className={styles.topSearch} onSubmit={find}>
          <Icon name="search" />
          <input
            key={query.get('q')}
            name="q"
            type="search"
            aria-label="Buscar en tus fotografías"
            placeholder="Buscar en tus fotografías"
            maxLength={120}
            defaultValue={query.get('q') ?? ''}
          />
        </form>
      </div>
      <div className={styles.topEnd}>
        {status?.role === 'administrator' && (
          <select
            className={styles.accessMode}
            aria-label="Modo de acceso"
            value={status.admin ? 'admin' : 'profile'}
            disabled={changingMode}
            onChange={(event) => {
              setChangingMode(true);
              setModeError('');
              void changeLibraryMode(
                event.currentTarget.value === 'admin',
              ).catch((failure) => {
                setModeError(errorMessage(failure));
                setChangingMode(false);
              });
            }}
          >
            <option value="profile">Mi perfil</option>
            <option value="admin">Administrador</option>
          </select>
        )}
        {modeError && (
          <span className={styles.modeError} role="alert">
            {modeError}
          </span>
        )}
        <Link
          className={styles.mobileSearch}
          to="/library?search=1"
          aria-label="Buscar"
        >
          <Icon name="search" />
        </Link>
        <ButtonLink
          variant="compact"
          to="/library/manage#upload"
          aria-label="Subir contenido"
        >
          <Icon name="plus" /> <span className={styles.uploadLabel}>Subir</span>
          <span className={styles.uploadAssist}>Subir archivos</span>
        </ButtonLink>
        <details
          className={styles.account}
          key={pathname + search}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && event.currentTarget.open) {
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary')?.focus();
            }
          }}
        >
          <summary title={name} aria-label="Opciones de cuenta">
            <Avatar name={name} />
          </summary>
          <div className={styles.menuPanel}>
            <div className={styles.accountName}>{name}</div>
            <Link to="/profile">Perfil</Link>
            <Link to="/profile#sessions">Sesiones</Link>
            <Appearance />
            <Button
              type="button"
              variant="subtle"
              disabled={loggingOut}
              onClick={onLogout}
            >
              {loggingOut ? 'Cerrando…' : 'Cerrar sesión'}
            </Button>
          </div>
        </details>
      </div>
    </header>
  );
}

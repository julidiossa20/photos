import { applicationDetails } from '@photos/shared';
import { AppSwitcher } from '@photos/ui/AppSwitcher';
import { RepresentationBanner } from '@photos/ui/RepresentationBanner';
import { type FormEvent, useState, useSyncExternalStore } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { android } from '../../services/api';
import { Avatar } from '../core/Avatar';
import { Button, ButtonLink } from '../core/Button';
import { Icon } from '../core/Icon';
import { IconButton } from '../core/IconButton';
import { useFamilyStatus } from '../pages/Library/familyState';
import { Brand } from './Brand';
import { FamilyModeSelector } from './FamilyModeSelector';
import styles from './LibraryLayout.module.css';

function subscribeLayout(update: () => void) {
  const narrow = window.matchMedia?.('(max-width: 767px)');
  narrow?.addEventListener?.('change', update);
  return () => narrow?.removeEventListener?.('change', update);
}
function isMobile() {
  return window.matchMedia?.('(max-width: 767px)')?.matches ?? false;
}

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
  const mobile = useSyncExternalStore(subscribeLayout, isMobile);
  const tools = (
    <>
      {!android && (
        <AppSwitcher
          current="photos"
          destinations={(status?.applications ?? ['photos']).map((id) => ({
            id,
            ...applicationDetails[id],
          }))}
        />
      )}
      <FamilyModeSelector />
    </>
  );
  const displayName = status?.represented?.name ?? name;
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
            placeholder="Buscar fotografías, álbumes o carpetas"
            maxLength={120}
            defaultValue={query.get('q') ?? ''}
          />
        </form>
      </div>
      <div className={styles.topEnd}>
        {!mobile && tools}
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
          <summary title={displayName} aria-label="Opciones de cuenta">
            <Avatar name={displayName} />
          </summary>
          <div className={styles.menuPanel}>
            <div className={styles.accountName}>{displayName}</div>
            {mobile && tools}
            {android ? (
              <Link to="/profile">Perfil</Link>
            ) : (
              <a href="/auth/?view=profile&return=photos">Perfil</a>
            )}
            {!status?.represented &&
              (android ? (
                <Link to="/profile#sessions">Sesiones</Link>
              ) : (
                <a href="/auth/?view=profile&return=photos#sessions">
                  Sesiones
                </a>
              ))}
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
      {status?.represented && (
        <div className={styles.representedAccount}>
          {android ? (
            `Como ${displayName}`
          ) : (
            <RepresentationBanner name={displayName} />
          )}
        </div>
      )}
    </header>
  );
}

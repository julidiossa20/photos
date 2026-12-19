import { Link, useLocation } from 'react-router-dom';
import {
  android,
  libraryCapabilities,
  libraryRouteAllowed,
} from '../../services/api';
import { Icon, type IconName } from '../core/Icon';
import styles from './LibraryLayout.module.css';

const groups = [
  {
    title: '',
    links: [
      { label: 'Fotografías', href: '/library', icon: 'photos' },
      { label: 'Álbumes', href: '/library/albums', icon: 'albums' },
    ],
  },
  {
    title: 'Biblioteca',
    links: [
      { label: 'Organizar', href: '/library/organize', icon: 'check' },
      { label: 'Etiquetas', href: '/library/tags', icon: 'tag' },
      { label: 'Lugares', href: '/library/places', icon: 'pin' },
      { label: 'Favoritos', href: '/library?view=favorites', icon: 'favorite' },
      { label: 'Archivo', href: '/library?view=archive', icon: 'archive' },
      { label: 'Papelera', href: '/library?view=trash', icon: 'trash' },
    ],
  },
  {
    title: 'Gestionar',
    links: [
      { label: 'Importaciones', href: '/library/manage', icon: 'upload' },
      { label: 'Almacenamiento', href: '/library/storage', icon: 'archive' },
      { label: 'Perfil', href: '/profile', icon: 'settings' },
      { label: 'Ayuda', href: '/help', icon: 'help' },
    ],
  },
] satisfies {
  title: string;
  links: { label: string; href: string; icon: IconName }[];
}[];

export function LibraryNavigation({
  bytes,
  admin,
}: {
  bytes?: number;
  admin: boolean;
}) {
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const album = pathname.startsWith('/library/albums') || params.has('album');
  const place =
    pathname === '/library/places' ||
    (pathname === '/library' && params.has('area'));
  const searching = pathname === '/library' && params.has('search') && !place;
  const current = pathname.startsWith('/help/')
    ? '/help'
    : place
      ? '/library/places'
      : pathname === '/library' && (params.has('review') || params.has('need'))
        ? '/library/organize'
        : album
          ? '/library/albums'
          : pathname === '/library' && !searching && params.has('view')
            ? `/library?view=${params.get('view')}`
            : searching
              ? ''
              : pathname;
  function link(label: string, href: string, icon: IconName) {
    const [path = '', query] = href.split('?');
    if (!libraryRouteAllowed(path, query ?? '')) return null;
    if (href === '/help' && !android)
      return (
        <a
          key={href}
          href="/auth/help?section=photos"
          className={styles.navItem}
        >
          <Icon name={icon} />
          <span>{label}</span>
        </a>
      );
    if (href === '/library/manage' && libraryCapabilities().ownContributions) {
      label = 'Mis aportaciones y solicitudes';
      href = '/library/family';
    }
    return (
      <Link
        key={href}
        to={href}
        className={styles.navItem}
        title={label}
        aria-label={label}
        aria-current={current === href ? 'page' : undefined}
      >
        <Icon name={icon} />
        <span>{label}</span>
      </Link>
    );
  }
  return (
    <>
      <aside className={styles.sidebar}>
        <nav aria-label="Biblioteca">
          {groups.map(({ title, links }) => (
            <div key={title} className={styles.navGroup}>
              {title && <div className={styles.navLabel}>{title}</div>}
              {links.map(({ label, href, icon }) => link(label, href, icon))}
              {!title &&
                admin &&
                link('Centro de control', '/library/control', 'settings')}
            </div>
          ))}
        </nav>
        {bytes !== undefined && (
          <div className={styles.storage} title="Espacio de los originales">
            <Icon name="archive" />
            <span>
              {new Intl.NumberFormat('es', { maximumFractionDigits: 1 }).format(
                bytes / 1024 ** 2,
              )}{' '}
              MiB en originales
            </span>
          </div>
        )}
      </aside>
      <nav className={styles.bottom} aria-label="Navegación móvil">
        <Link
          to="/library"
          aria-current={current === '/library' ? 'page' : undefined}
        >
          <Icon name="photos" />
          <span>Fotos</span>
        </Link>
        <Link to="/library/albums" aria-current={album ? 'page' : undefined}>
          <Icon name="albums" />
          <span>Álbumes</span>
        </Link>
        <Link
          to="/library?search=1"
          aria-current={searching ? 'page' : undefined}
        >
          <Icon name="search" />
          <span>Buscar</span>
        </Link>
        <details
          className={styles.mobileMenu}
          key={pathname + search}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && event.currentTarget.open) {
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary')?.focus();
            }
          }}
        >
          <summary>
            <Icon name="more" />
            <span>Más</span>
          </summary>
          <div className={styles.menuPanel}>
            {groups
              .slice(1)
              .flatMap(({ links }) =>
                links.map(({ label, href, icon }) => link(label, href, icon)),
              )}
            {admin && link('Centro de control', '/library/control', 'settings')}
          </div>
        </details>
      </nav>
    </>
  );
}

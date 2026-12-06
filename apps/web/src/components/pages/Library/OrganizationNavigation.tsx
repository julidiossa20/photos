import type { FolderReference } from '@photos/shared';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../core/Button';
import styles from './AlbumsPage.module.css';

export function organizationUrl(id?: string | null) {
  return id ? `/library/albums/folders/${id}` : '/library/albums';
}

export function OrganizationBreadcrumbs({
  path,
  album,
}: {
  path: FolderReference[];
  album?: string;
}) {
  return (
    <nav aria-label="Ruta de álbumes" className={styles.breadcrumbs}>
      <Link to={organizationUrl()}>Álbumes</Link>
      {path.map(({ id, name }, index) => (
        <span key={id}>
          {' '}
          /{' '}
          {album || index < path.length - 1 ? (
            <Link to={organizationUrl(id)}>{name}</Link>
          ) : (
            <span aria-current="page">{name}</span>
          )}
        </span>
      ))}
      {album && (
        <span>
          {' '}
          / <span aria-current="page">{album}</span>
        </span>
      )}
    </nav>
  );
}

export function OrganizationSearch({
  query,
  onSearch,
}: {
  query: string;
  onSearch(value: string): void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSearch(
      String(new FormData(event.currentTarget).get('query') ?? '').trim(),
    );
  }
  return (
    <form className={styles.controls} onSubmit={submit}>
      <input
        key={query}
        type="search"
        name="query"
        maxLength={120}
        defaultValue={query}
        aria-label="Buscar carpetas o álbumes"
        placeholder="Buscar carpetas o álbumes"
      />
      <Button type="submit" variant="secondary">
        Buscar
      </Button>
      {query && (
        <Button type="button" variant="subtle" onClick={() => onSearch('')}>
          Limpiar
        </Button>
      )}
    </form>
  );
}

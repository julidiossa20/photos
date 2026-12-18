import type { FolderReference } from '@photos/shared';
import { useState } from 'react';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import styles from './AlbumsPage.module.css';
import { OrganizationSearch } from './OrganizationNavigation';
import { useOrganization } from './useOrganization';

export type FolderDestination = { id: string | null; label: string };
export const rootDestination: FolderDestination = {
  id: null,
  label: 'Álbumes (raíz)',
};

type Choice =
  | {
      kind: 'folder';
      excluded: string[];
      destination?: FolderDestination;
      onChoose(value: FolderDestination): void;
    }
  | {
      kind: 'album';
      selected: string[];
      memberships: string[];
      onToggle(id: string): void;
      onBrowse?(destination: FolderDestination): void;
    };

export function CollectionPicker({
  choice,
  disabled,
  revision,
}: {
  choice: Choice;
  disabled?: boolean;
  revision?: number;
}) {
  const [path, setPath] = useState<FolderReference[]>([]);
  const [query, setQuery] = useState('');
  function browse(next: FolderReference[]) {
    setPath(next);
    setQuery('');
    if (choice.kind === 'album')
      choice.onBrowse?.(
        next.length
          ? {
              id: next.at(-1)?.id ?? null,
              label: next.map(({ name }) => name).join(' / '),
            }
          : rootDestination,
      );
  }
  return (
    <section
      className={styles.picker}
      aria-label={
        choice.kind === 'folder' ? 'Carpeta de destino' : 'Álbumes de destino'
      }
    >
      <OrganizationSearch query={query} onSearch={setQuery} />
      <div className={styles.controls}>
        <Button type="button" variant="subtle" onClick={() => browse([])}>
          Álbumes
        </Button>
        {path.map(({ id, name }, index) => (
          <Button
            key={id}
            type="button"
            variant="subtle"
            onClick={() => browse(path.slice(0, index + 1))}
          >
            {name}
          </Button>
        ))}
      </div>
      <PickerEntries
        key={JSON.stringify([path.at(-1)?.id, query, revision])}
        path={path}
        query={query}
        browse={browse}
        choice={choice}
        disabled={disabled}
      />
    </section>
  );
}

function PickerEntries({
  path,
  query,
  browse,
  choice,
  disabled,
}: {
  path: FolderReference[];
  query: string;
  browse(path: FolderReference[]): void;
  choice: Choice;
  disabled?: boolean;
}) {
  const folderId = path.at(-1)?.id;
  const { page, error, loading, loadMore, retry, refresh } = useOrganization({
    folderId,
    query,
    kind: choice.kind === 'folder' ? 'folder' : undefined,
  });
  const currentPath = page?.breadcrumbs.length ? page.breadcrumbs : path;
  const allowed =
    choice.kind === 'folder' &&
    !currentPath.some(({ id }) => choice.excluded.includes(id));
  const items = page?.items.filter((entry) =>
    choice.kind === 'album'
      ? !entry.smart
      : ![entry.id, ...entry.path.map(({ id }) => id)].some((id) =>
          choice.excluded.includes(id),
        ),
  );
  return (
    <>
      {choice.kind === 'folder' && allowed && !query && (
        <Button
          type="button"
          variant="secondary"
          disabled={disabled}
          onClick={() =>
            choice.onChoose(
              folderId
                ? {
                    id: folderId,
                    label: currentPath.map(({ name }) => name).join(' / '),
                  }
                : rootDestination,
            )
          }
        >
          Elegir {folderId ? 'esta carpeta' : 'Álbumes (raíz)'}
        </Button>
      )}
      {choice.kind === 'folder' && choice.destination && (
        <p>Destino elegido: {choice.destination.label}</p>
      )}
      {error && (
        <>
          <Feedback error>{error}</Feedback>
          <Button type="button" onClick={retry}>
            Reintentar
          </Button>
        </>
      )}
      {loading && <Feedback>Cargando…</Feedback>}
      {items?.length === 0 && (
        <p>{query ? 'Sin coincidencias.' : 'Aquí no hay más destinos.'}</p>
      )}
      <ul className={styles.pickerEntries}>
        {items?.map((entry) => (
          <li key={`${entry.kind}:${entry.id}`}>
            {entry.kind === 'folder' ? (
              <Button
                type="button"
                variant="subtle"
                onClick={() =>
                  browse([...entry.path, { id: entry.id, name: entry.name }])
                }
              >
                Abrir {entry.name}
              </Button>
            ) : (
              choice.kind === 'album' && (
                <label>
                  <input
                    type="checkbox"
                    checked={
                      choice.selected.includes(entry.id) ||
                      choice.memberships.includes(entry.id)
                    }
                    disabled={
                      disabled ||
                      choice.memberships.includes(entry.id) ||
                      (choice.selected.length >= 20 &&
                        !choice.selected.includes(entry.id))
                    }
                    onChange={() => choice.onToggle(entry.id)}
                  />
                  {entry.name}
                  {choice.memberships.includes(entry.id) && ' (ya añadido)'}
                </label>
              )
            )}
            {query && (
              <small>
                {['Álbumes', ...entry.path.map(({ name }) => name)].join(' / ')}
              </small>
            )}
          </li>
        ))}
      </ul>
      {page?.nextOffset != null && !error && (
        <Button
          type="button"
          variant="secondary"
          disabled={loading}
          onClick={loadMore}
        >
          Ver más
        </Button>
      )}
      {page && !error && (
        <Button
          type="button"
          variant="subtle"
          disabled={disabled || loading}
          onClick={refresh}
        >
          Actualizar destinos
        </Button>
      )}
    </>
  );
}

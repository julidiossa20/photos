import {
  type AlbumOrigin,
  type OrganizationEntry,
  type OrganizationSort,
  organizationSorts,
} from '@photos/shared';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { api, canManageLibrary, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { HelpLink } from '../Help/HelpLink';
import styles from './AlbumsPage.module.css';
import { OrganizationCard } from './OrganizationCard';
import {
  type OrganizationAction,
  OrganizationDialog,
} from './OrganizationDialog';
import {
  OrganizationBreadcrumbs,
  OrganizationSearch,
  organizationUrl,
} from './OrganizationNavigation';
import { useOrganization } from './useOrganization';

const sortLabels: Record<OrganizationSort, string> = {
  name: 'Nombre A–Z',
  'name-desc': 'Nombre Z–A',
  created: 'Creación reciente',
  updated: 'Modificación reciente',
};
const layoutPreference = 'photos.organization.layout';
type Layout = 'grid' | 'list';

export function AlbumsPage() {
  const { folderId } = useParams();
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const requestedSort = params.get('sort');
  const sort =
    organizationSorts.find((value) => value === requestedSort) ?? 'name';
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState('');
  const [layout, setLayout] = useState<Layout>(() =>
    localStorage.getItem(layoutPreference) === 'list' ? 'list' : 'grid',
  );
  function setFilter(key: 'q' | 'sort', value: string) {
    setMessage('');
    setParams((previous) => {
      if (value) previous.set(key, value);
      else previous.delete(key);
      return previous;
    });
  }
  function refresh(note: string) {
    setMessage(note);
    setRevision((value) => value + 1);
  }
  return (
    <>
      {message && <Feedback>{message}</Feedback>}
      <OrganizationContents
        key={JSON.stringify([folderId, query, sort, revision])}
        folderId={folderId}
        query={query}
        sort={sort}
        layout={layout}
        onSearch={(value) => setFilter('q', value)}
        onSort={(value) => setFilter('sort', value)}
        onLayout={(value) => {
          setLayout(value);
          localStorage.setItem(layoutPreference, value);
        }}
        refresh={refresh}
        createFolder={params.get('create') === 'folder' && canManageLibrary()}
        onCloseCreate={() =>
          setParams(
            (previous) => {
              previous.delete('create');
              return previous;
            },
            { replace: true },
          )
        }
      />
    </>
  );
}

function OrganizationContents({
  folderId,
  query,
  sort,
  layout,
  onSearch,
  onSort,
  onLayout,
  refresh,
  createFolder,
  onCloseCreate,
}: {
  folderId?: string;
  query: string;
  sort: OrganizationSort;
  layout: Layout;
  onSearch(value: string): void;
  onSort(value: string): void;
  onLayout(value: Layout): void;
  refresh(note: string): void;
  createFolder: boolean;
  onCloseCreate(): void;
}) {
  const {
    page,
    error,
    loading,
    loadMore,
    retry,
    refresh: refreshPage,
  } = useOrganization({
    folderId,
    query,
    sort,
  });
  const [operation, setOperation] = useState<OrganizationAction | undefined>(
    () => (createFolder ? { action: 'create', kind: 'folder' } : undefined),
  );
  const [selection, setSelection] = useState<OrganizationEntry[]>([]);
  const path = page?.breadcrumbs ?? [];

  function toggle(item: OrganizationEntry) {
    setSelection((current) =>
      current.some(({ id, kind }) => id === item.id && kind === item.kind)
        ? current.filter(({ id, kind }) => id !== item.id || kind !== item.kind)
        : current.length < 100
          ? [...current, item]
          : current,
    );
  }
  return (
    <>
      {folderId && <OrganizationBreadcrumbs path={path} />}
      <PageHeading
        title={
          query
            ? 'Resultados de álbumes'
            : (path.at(-1)?.name ?? (folderId ? 'Carpeta' : 'Álbumes'))
        }
        actions={
          !query &&
          (!folderId || page) && (
            <div className={styles.controls}>
              <HelpLink article="albums" topic="carpetas y álbumes" />
              {folderId && (
                <ButtonLink
                  to={`/library?folder=${folderId}`}
                  variant="secondary"
                >
                  Ver fotografías
                </ButtonLink>
              )}
              {(canManageLibrary() || page?.canOrganize) && (
                <>
                  <Button
                    type="button"
                    onClick={() =>
                      setOperation({ action: 'create', kind: 'album' })
                    }
                  >
                    Crear álbum
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      setOperation({ action: 'create', kind: 'folder' })
                    }
                  >
                    Crear carpeta
                  </Button>
                </>
              )}
            </div>
          )
        }
      />
      <div className={styles.controls}>
        <OrganizationSearch query={query} onSearch={onSearch} />
        <label>
          Orden{' '}
          <select value={sort} onChange={(event) => onSort(event.target.value)}>
            {organizationSorts.map((value) => (
              <option key={value} value={value}>
                {sortLabels[value]}
              </option>
            ))}
          </select>
        </label>
        <fieldset
          className={styles.layoutControls}
          aria-label="Vista de álbumes"
        >
          <Button
            type="button"
            variant="secondary"
            aria-pressed={layout === 'grid'}
            onClick={() => onLayout('grid')}
          >
            Cuadrícula
          </Button>
          <Button
            type="button"
            variant="secondary"
            aria-pressed={layout === 'list'}
            onClick={() => onLayout('list')}
          >
            Lista
          </Button>
        </fieldset>
      </div>
      {selection.length > 0 && (
        <div className={styles.controls}>
          <span role="status">
            {selection.length} seleccionados
            {selection.length === 100 ? ' (máximo por movimiento)' : ''}
          </span>
          <Button
            type="button"
            onClick={() => setOperation({ action: 'move', items: selection })}
          >
            Mover selección
          </Button>
          <Button
            type="button"
            variant="subtle"
            onClick={() => setSelection([])}
          >
            Limpiar selección
          </Button>
        </div>
      )}
      {error && (
        <div className={styles.controls}>
          <Feedback error>{error}</Feedback>
          <Button type="button" onClick={retry}>
            Reintentar
          </Button>
          <ButtonLink to={organizationUrl()} variant="secondary">
            Ir a Álbumes
          </ButtonLink>
        </div>
      )}
      {loading && <Feedback>Cargando carpetas y álbumes…</Feedback>}
      {!loading && !error && page?.items.length === 0 && (
        <Feedback>
          {query
            ? 'No encontramos carpetas ni álbumes con esa búsqueda.'
            : 'Aquí todavía no hay carpetas ni álbumes.'}
        </Feedback>
      )}
      <div className={layout === 'list' ? styles.rows : styles.cards}>
        {page?.items.map((item) => (
          <OrganizationCard
            key={`${item.kind}:${item.id}`}
            item={item}
            selected={selection.some(
              ({ kind, id }) => kind === item.kind && id === item.id,
            )}
            showPath={Boolean(query)}
            list={layout === 'list'}
            onToggle={() => toggle(item)}
            onAction={setOperation}
          />
        ))}
      </div>
      {page && !error && (
        <div className={styles.controls}>
          {page.nextOffset != null && (
            <Button
              type="button"
              variant="secondary"
              onClick={loadMore}
              disabled={loading}
            >
              Ver más
            </Button>
          )}
          <Button
            type="button"
            variant="subtle"
            disabled={loading}
            onClick={() => {
              setSelection([]);
              refreshPage();
            }}
          >
            Actualizar lista
          </Button>
        </div>
      )}
      {operation && (
        <OrganizationDialog
          operation={operation}
          initialFolder={
            folderId
              ? {
                  id: folderId,
                  label: path.map(({ name }) => name).join(' / '),
                }
              : undefined
          }
          onClose={() => {
            setOperation(undefined);
            if (createFolder) onCloseCreate();
          }}
          onSaved={(message) => {
            if (createFolder) onCloseCreate();
            refresh(message);
          }}
        />
      )}
      {canManageLibrary() && !folderId && !query && page && !error && (
        <TakeoutAlbums refresh={refresh} />
      )}
    </>
  );
}

function TakeoutAlbums({ refresh }: { refresh(note: string): void }) {
  const [origins, setOrigins] = useState<AlbumOrigin[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    void api
      .listAlbumOrigins(request.signal)
      .then(setOrigins)
      .catch((failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      });
    return () => request.abort();
  }, []);
  async function add(origin: AlbumOrigin) {
    setBusy(true);
    setError('');
    try {
      await api.createAlbumFromOrigin(origin);
      setOrigins((current) =>
        current.filter(
          (entry) =>
            entry.jobId !== origin.jobId || entry.folder !== origin.folder,
        ),
      );
      refresh('Álbum de Takeout creado.');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {error && <Feedback error>{error}</Feedback>}
      {origins.length > 0 && (
        <section>
          <h2>Agrupaciones de Takeout</h2>
          <ul>
            {origins.map((origin) => (
              <li key={`${origin.jobId}:${origin.folder}`}>
                {origin.folder} · {origin.count} archivos{' '}
                <Button
                  type="button"
                  variant="subtle"
                  disabled={busy}
                  onClick={() => void add(origin)}
                >
                  Crear álbum de esta agrupación
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

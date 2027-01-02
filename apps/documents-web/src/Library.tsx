import { ApiError } from '@photos/api-client';
import { isNative } from '@photos/native';
import type {
  DocumentDateCriterion,
  DocumentFolder,
  DocumentItem,
} from '@photos/shared';
import { Button, ButtonLink } from '@photos/ui/Button';
import { ContextMenu } from '@photos/ui/ContextMenu';
import { Dialog } from '@photos/ui/Dialog';
import { EmptyState } from '@photos/ui/EmptyState';
import { Feedback } from '@photos/ui/Feedback';
import { FieldHelp } from '@photos/ui/FieldHelp';
import { showFieldErrors } from '@photos/ui/formFeedback';
import { Icon } from '@photos/ui/Icon';
import { IconButton } from '@photos/ui/IconButton';
import { InputField } from '@photos/ui/InputField';
import { Pagination } from '@photos/ui/Pagination';
import { Panel } from '@photos/ui/Panel';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, json, message } from './api';
import { periodLabel } from './components/pages/library/chronology';
import {
  DocumentFilters,
  FilterChips,
  filterKeys,
} from './components/pages/library/DocumentFilters';
import {
  DocumentCollection,
  selectionLimit,
} from './components/pages/library/DocumentGroups';
import { LibraryHome } from './components/pages/library/LibraryHome';
import {
  LibraryNavigation,
  navigation,
} from './components/pages/library/LibraryNavigation';
import {
  FolderSearch,
  LibraryToolbar,
  type SearchScope,
} from './components/pages/library/LibraryToolbar';
import {
  readPosition,
  savePosition,
} from './components/pages/library/navigationMemory';
import {
  type LibraryPreferences,
  readFolderShortcuts,
  readPreferences,
  rememberFolder,
  savePreferences,
  toggleFavoriteFolder,
} from './components/pages/library/preferences';
import { SelectionBar } from './components/pages/library/SelectionBar';
import {
  TimelineOverview,
  TimelineRail,
} from './components/pages/library/Timeline';
import { useDocumentCatalog } from './components/pages/library/useDocumentCatalog';
import { NativeDocumentUpload } from './components/pages/upload/NativeDocumentUpload';
import { Upload } from './Upload';

const emptyDescriptions: Record<string, string> = {
  library: 'Sube un documento o abre otra carpeta para seguir explorando.',
  recent: 'Aquí aparecerán los documentos subidos recientemente.',
  favorites: 'Marca un documento con el corazón para encontrarlo aquí.',
  expiring:
    'Indica la fecha de vencimiento al editar un pasaporte, un seguro o un permiso y lo verás aquí ordenado por fecha.',
  archive:
    'Los documentos archivados aparecerán aquí. Puedes desarchivarlos cuando los necesites.',
  trash:
    'Los documentos retirados aparecerán aquí mientras se puedan restaurar.',
  contributions: 'Puedes consultar aquí el estado de tus aportaciones.',
  review: 'Las nuevas aportaciones aparecerán aquí para su revisión.',
  removals: 'Por ahora no hay solicitudes de eliminación que revisar.',
};
/** Views whose documents can be browsed by years and months. */
const chronologicalViews = new Set(['library', 'favorites', 'archive']);
const criteria: readonly string[] = ['document', 'added', 'expiry'];
const positionKeys = ['offset', 'from', 'cursor'];

function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function Library({
  admin,
  context = '',
}: {
  admin: boolean;
  context?: string;
}) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const view = params.get('view') ?? 'library';
  const current = params.get('folder') ?? '';
  const query = params.get('q');
  const [folders, setFolders] = useState<DocumentFolder[]>([]);
  const [revision, reload] = useState(0);
  const [error, setError] = useState('');
  const [folderErrors, setFolderErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const [upload, setUpload] = useState(false);
  const [folderDialog, setFolderDialog] = useState<'new' | 'edit'>();
  const [retired, setRetired] = useState<{ id: string; name: string }[]>([]);
  const [impact, setImpact] = useState<{
    folders: number;
    documents: number;
  }>();
  const [preferences, setPreferences] = useState(readPreferences);
  const [shortcuts, setShortcuts] = useState(readFolderShortcuts);
  const [selected, setSelected] = useState<string[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [year, setYear] = useState('');
  const [activePeriod, setActivePeriod] = useState<string>();
  const [busy, setBusy] = useState(false);
  const active = folders.find((folder) => folder.id === current);
  const children = folders.filter(
    (folder) => (folder.parentId ?? '') === current,
  );
  const ancestors: DocumentFolder[] = [];
  let node = active;
  while (node && ancestors.length < 12) {
    ancestors.unshift(node);
    node = folders.find((folder) => folder.id === node?.parentId);
  }
  const bound = params.toString();
  // The start page replaces the catalog only when nothing narrows the library.
  const start = view === 'library' && !bound;
  const chronologyAvailable = chronologicalViews.has(view);
  const defaultOrder = chronologyAvailable && !query ? 'date' : 'recent';
  const order = params.get('order') ?? defaultOrder;
  const chronological = chronologyAvailable && order === 'date';
  const orderLocked = view === 'expiring' || view === 'organize';
  const criterionParam = params.get('criterion') ?? '';
  const criterion = (
    criteria.includes(criterionParam) ? criterionParam : preferences.criterion
  ) as DocumentDateCriterion;
  const level = chronological ? preferences.level : 'documents';
  const fromPeriod = params.get('from');
  const fromPath = `/?${bound}`;
  const catalogQuery = useMemo(() => {
    const next = new URLSearchParams(bound);
    if (chronological) {
      next.set('order', 'date');
      next.set('criterion', criterion);
      next.delete('offset');
      if (criterion === 'added') next.set('timeZone', browserTimeZone());
    }
    return next.toString();
  }, [bound, chronological, criterion]);
  const periodsQuery = useMemo(() => {
    if (!chronological || start) return null;
    const next = new URLSearchParams(catalogQuery);
    for (const key of [...positionKeys, 'order']) next.delete(key);
    return next.toString();
  }, [catalogQuery, chronological, start]);
  const catalog = useDocumentCatalog({
    query: catalogQuery,
    periodsQuery,
    revision,
    enabled: !start && level === 'documents',
    scope: `${context}:${admin ? 'administrator' : 'member'}`,
  });
  const list = catalog.items ?? [];
  // biome-ignore lint/correctness/useExhaustiveDependencies: Mutations reload the folder tree.
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      api.documents<DocumentFolder[]>('/folders', {}, controller.signal),
      admin && view === 'trash'
        ? api.documents<{ id: string; name: string }[]>(
            '/folders/retired',
            {},
            controller.signal,
          )
        : Promise.resolve([]),
    ]).then(
      ([nextFolders, removed]) => {
        if (controller.signal.aborted) return;
        setFolders(nextFolders);
        setRetired(removed);
      },
      (failure) => {
        if (!controller.signal.aborted) setError(message(failure));
      },
    );
    return () => controller.abort();
  }, [revision, admin, view]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: A new query starts with an empty selection.
  useEffect(() => {
    setSelected([]);
    setError('');
  }, [catalogQuery]);
  const activeId = active?.id;
  useEffect(() => {
    if (!activeId) return;
    rememberFolder(activeId);
    setShortcuts(readFolderShortcuts());
  }, [activeId]);
  // Returning from the viewer brings back the opened document, loading more pages if needed.
  const restoring = useRef<{ attempts: number }>(undefined);
  useEffect(() => {
    restoring.current =
      readPosition()?.from === fromPath ? { attempts: 0 } : undefined;
  }, [fromPath]);
  const { items, hasMore, loadMore, loadedQuery } = catalog;
  useEffect(() => {
    const target = restoring.current;
    if (!target || !items || loadedQuery !== catalogQuery) return;
    const position = readPosition();
    const id = position?.id;
    const card =
      id && /^[0-9a-f-]+$/i.test(id)
        ? document.querySelector<HTMLElement>(`[data-id="${id}"]`)
        : null;
    if (card) {
      card.scrollIntoView?.({ block: 'center' });
      card.querySelector<HTMLElement>('a')?.focus({ preventScroll: true });
    } else if (id && hasMore && target.attempts < 10) {
      target.attempts += 1;
      void loadMore();
      return;
    } else if (position) window.scrollTo?.(0, position.scrollY);
    restoring.current = undefined;
  }, [items, hasMore, loadMore, loadedQuery, catalogQuery]);
  function updatePreferences(patch: Partial<LibraryPreferences>) {
    setPreferences((value) => ({ ...value, ...patch }));
    savePreferences({ ...readPreferences(), ...patch });
  }
  function changeParams(change: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(params);
    change(next);
    for (const key of positionKeys) if (key !== 'from') next.delete(key);
    setParams(next);
  }
  function select(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'offset') next.delete('offset');
    setParams(next);
  }
  function setOrder(value: string) {
    const chosen = value === 'date' && !chronologyAvailable ? 'recent' : value;
    changeParams((next) => {
      if (chosen === defaultOrder) next.delete('order');
      else next.set('order', chosen);
      next.delete('from');
    });
  }
  function setCriterion(value: DocumentDateCriterion) {
    updatePreferences({ criterion: value });
    if (params.has('criterion') || fromPeriod)
      changeParams((next) => {
        next.delete('criterion');
        next.delete('from');
      });
  }
  function jump(period: string) {
    const header = document.getElementById(`period-${period}`);
    if (level === 'documents' && header) {
      header.scrollIntoView?.({ block: 'start' });
      return;
    }
    if (level !== 'documents') updatePreferences({ level: 'documents' });
    changeParams((next) => next.set('from', period));
    window.scrollTo?.(0, 0);
  }
  function search(value: string, scope: SearchScope) {
    changeParams((next) => {
      if (value) next.set('q', value);
      else next.delete('q');
      next.delete('subfolders');
      next.delete('from');
      if (scope === 'subfolders') next.set('subfolders', '1');
      if (scope === 'library') next.delete('folder');
    });
  }
  function openItem(item: DocumentItem & { period?: string }) {
    savePosition({
      from: fromPath,
      id: item.id,
      ...(item.period ? { period: item.period } : {}),
      scrollY: window.scrollY,
      ids: list.map(({ id }) => id),
    });
  }
  async function toggleFavorite(item: DocumentItem) {
    setError('');
    setNotice('');
    try {
      await api.documents(
        `/${item.id}`,
        json('PATCH', { favorite: !item.favorite }),
      );
      catalog.update(item.id, { favorite: !item.favorite });
      setNotice('Favoritos actualizados.');
    } catch (failure) {
      setError(message(failure));
    }
  }
  async function mutate(
    work: () => Promise<unknown>,
    feedback: string,
    form?: HTMLFormElement,
  ) {
    if (busy) return false;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
      setNotice(feedback);
      reload((value) => value + 1);
      setFolderDialog(undefined);
      return true;
    } catch (failure) {
      if (form && failure instanceof ApiError && failure.issues?.length)
        setFolderErrors(showFieldErrors(form, failure.issues));
      else setError(message(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }
  function saveFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFolderErrors({});
    const form = new FormData(event.currentTarget);
    const input = {
      name: form.get('name'),
      description: form.get('description'),
      parentId: form.get('parentId') || null,
    };
    void mutate(
      () =>
        api.documents(
          folderDialog === 'edit' && active
            ? `/folders/${active.id}`
            : '/folders',
          json(folderDialog === 'edit' ? 'PATCH' : 'POST', input),
        ),
      'Carpeta guardada.',
      event.currentTarget,
    );
  }
  const heading = query
    ? `Resultados para «${query}»`
    : (active?.name ??
      navigation.find(([key]) => key === view)?.[1] ??
      'Documentos');
  const favoriteFolder = Boolean(
    active && shortcuts.favorites.includes(active.id),
  );
  const activeFilters = filterKeys.filter((key) => params.get(key)).length;
  const canSelect = selecting || list.some((item) => item.canOrganize);
  const row = (item: DocumentItem) => ({
    item,
    admin,
    from: fromPath,
    checked: selected.includes(item.id),
    selectionFull: selected.length >= selectionLimit,
    select: (checked: boolean) =>
      setSelected((previous) =>
        checked
          ? [...previous, item.id]
          : previous.filter((id) => id !== item.id),
      ),
    toggleFavorite: () => void toggleFavorite(item),
    open: () => openItem(item),
  });
  return (
    <div className="documents-layout">
      <LibraryNavigation
        folders={folders}
        ancestors={ancestors}
        current={current}
        view={view}
        admin={admin}
        shortcuts={shortcuts}
      />
      <main className="documents-main" id="documents-main">
        <nav className="documents-breadcrumbs" aria-label="Ruta de la carpeta">
          <Link to="/">Biblioteca</Link>
          {ancestors.map((folder) => (
            <Link key={folder.id} to={`/?folder=${folder.id}`}>
              {folder.name}
            </Link>
          ))}
        </nav>
        <div className="documents-heading">
          <div>
            <div className="documents-title">
              <h1>{heading}</h1>
              {active && (
                <IconButton
                  icon="favorite"
                  label={
                    favoriteFolder
                      ? 'Quitar la carpeta de Accesos rápidos'
                      : 'Añadir la carpeta a Accesos rápidos'
                  }
                  aria-pressed={favoriteFolder}
                  onClick={() =>
                    setShortcuts((value) => ({
                      ...value,
                      favorites: toggleFavoriteFolder(active.id),
                    }))
                  }
                />
              )}
            </div>
            {active?.description && <p>{active.description}</p>}
          </div>
          <div className="documents-actions">
            {start && (
              <ButtonLink variant="secondary" to="/?view=library">
                <Icon name="calendar" />
                Ver por fechas
              </ButtonLink>
            )}
            <ContextMenu
              label={active ? 'Acciones de la carpeta' : 'Más acciones'}
              actions={[
                ...(admin || active?.canOrganize
                  ? [
                      {
                        label: 'Nueva carpeta',
                        icon: 'plus' as const,
                        onSelect: () => setFolderDialog('new'),
                      },
                    ]
                  : []),
                ...(active?.canOrganize && (admin || active.parentId)
                  ? [
                      {
                        label: 'Editar carpeta',
                        icon: 'edit' as const,
                        onSelect: () => setFolderDialog('edit'),
                      },
                    ]
                  : []),
                ...(admin && active
                  ? [
                      {
                        label: 'Retirar carpeta',
                        icon: 'trash' as const,
                        danger: true,
                        disabled: busy,
                        onSelect: () => {
                          void api
                            .documents<{ folders: number; documents: number }>(
                              `/folders/${active.id}/impact`,
                            )
                            .then(setImpact, (failure) =>
                              setError(message(failure)),
                            );
                        },
                      },
                    ]
                  : []),
              ]}
            />
            <Button
              disabled={!admin && !folders.length}
              onClick={() => setUpload(true)}
            >
              <Icon name="upload" />
              Subir
            </Button>
          </div>
        </div>
        {start && error && <Feedback error>{error}</Feedback>}
        {start && notice && <Feedback>{notice}</Feedback>}
        {start && <LibraryHome folders={folders} revision={revision} />}
        {active && view === 'library' && (
          <FolderSearch
            key={bound}
            folderName={active.name}
            query={query ?? ''}
            scope={params.get('subfolders') === '1' ? 'subfolders' : 'folder'}
            search={search}
          />
        )}
        {view === 'library' && !query && !start && children.length > 0 && (
          <section>
            <h2>Carpetas</h2>
            <div className="documents-folders">
              {children.map((folder) => (
                <Link
                  className="documents-folder"
                  key={folder.id}
                  to={`/?folder=${folder.id}`}
                  title={folder.name}
                >
                  <span className="documents-folder-icon">
                    <Icon name="folder" />
                  </span>
                  <span>
                    <strong>{folder.name}</strong>
                    {folder.description && <small>{folder.description}</small>}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}
        {view === 'trash' && retired.length > 0 && (
          <Panel>
            <h2>Carpetas retiradas</h2>
            <ul className="documents-retired">
              {retired.map((folder) => (
                <li key={folder.id}>
                  <span>{folder.name}</span>
                  <Button
                    disabled={busy}
                    variant="secondary"
                    onClick={() =>
                      void mutate(
                        () =>
                          api.documents(
                            `/folders/${folder.id}/restore`,
                            json('POST', {}),
                          ),
                        'Carpeta recuperada.',
                      )
                    }
                  >
                    Restaurar
                  </Button>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        <section hidden={start} className="documents-catalog">
          <LibraryToolbar
            title={
              view === 'library' && !query
                ? current
                  ? 'En esta carpeta'
                  : 'Todos los documentos'
                : 'Resultados'
            }
            chronologyAvailable={chronologyAvailable}
            chronological={chronological}
            level={level}
            setLevel={(value) => {
              if (value === 'years') setYear('');
              updatePreferences({ level: value });
            }}
            criterion={criterion}
            setCriterion={setCriterion}
            order={order}
            setOrder={setOrder}
            orderLocked={orderLocked}
            layout={preferences.layout}
            setLayout={(value) => updatePreferences({ layout: value })}
            density={preferences.density}
            setDensity={(value) => updatePreferences({ density: value })}
            filtersOpen={filtersOpen}
            toggleFilters={() => setFiltersOpen((value) => !value)}
            activeFilters={activeFilters}
            selecting={selecting}
            toggleSelecting={() => {
              if (selecting) setSelected([]);
              setSelecting(!selecting);
            }}
            canSelect={canSelect && level === 'documents'}
          />
          {filtersOpen && (
            <DocumentFilters
              params={params}
              setParams={setParams}
              close={() => setFiltersOpen(false)}
            />
          )}
          <FilterChips params={params} setParams={setParams} />
          {error && <Feedback error>{error}</Feedback>}
          {catalog.error && (
            <EmptyState
              tone="error"
              title={
                catalog.items
                  ? 'No pudimos cargar más documentos'
                  : 'No pudimos cargar los documentos'
              }
              description={`${catalog.error} Tus documentos no se han modificado. Vuelve a intentarlo; si el problema continúa, avisa a quien administra la biblioteca.`}
              action={<Button onClick={catalog.retry}>Reintentar</Button>}
            />
          )}
          {notice && <Feedback>{notice}</Feedback>}
          {level !== 'documents' ? (
            <TimelineOverview
              level={level}
              periods={catalog.periods}
              criterion={criterion}
              year={year || undefined}
              openYear={(value) => {
                setYear(value);
                if (value) updatePreferences({ level: 'months' });
              }}
              openPeriod={jump}
            />
          ) : (
            <>
              {chronological && fromPeriod && (
                <p className="documents-from" role="status">
                  Mostrando desde {periodLabel(fromPeriod, criterion)}.{' '}
                  <Button
                    variant="subtle"
                    onClick={() => changeParams((next) => next.delete('from'))}
                  >
                    Ver los más recientes
                  </Button>
                </p>
              )}
              {!catalog.items && !catalog.error && (
                <Feedback>Cargando documentos…</Feedback>
              )}
              {catalog.items && list.length === 0 && (
                <EmptyState
                  title={
                    query
                      ? 'No encontramos documentos'
                      : 'Todavía no hay documentos en esta vista'
                  }
                  description={
                    query || activeFilters
                      ? 'Prueba otra palabra o elimina algún filtro.'
                      : (emptyDescriptions[view] ?? emptyDescriptions.library)
                  }
                />
              )}
              {selecting && (
                <SelectionBar
                  selected={selected}
                  setSelected={setSelected}
                  items={list}
                  view={view}
                  admin={admin}
                  folders={folders}
                  busy={busy}
                  error={error}
                  mutate={mutate}
                />
              )}
              <div
                className={
                  chronological
                    ? 'documents-chronology'
                    : 'documents-chronology is-flat'
                }
              >
                <DocumentCollection
                  items={list}
                  grouped={chronological}
                  periods={catalog.periods}
                  criterion={criterion}
                  layout={preferences.layout}
                  density={preferences.density}
                  selecting={selecting}
                  selected={selected}
                  setSelected={setSelected}
                  row={row}
                  order={order}
                  setOrder={setOrder}
                  sortable={!orderLocked}
                  hasMore={hasMore}
                  loadMore={loadMore}
                  loadingMore={catalog.loadingMore}
                  onActive={setActivePeriod}
                />
                {chronological && (
                  <TimelineRail
                    periods={catalog.periods}
                    criterion={criterion}
                    active={activePeriod}
                    jump={jump}
                  />
                )}
              </div>
              {!chronological &&
                (list.length > 0 || Number(params.get('offset')) > 0) && (
                  <Pagination
                    offset={Number(params.get('offset')) || 0}
                    nextOffset={catalog.nextOffset}
                    onPage={(value) => select('offset', String(value))}
                    summary={
                      list.length > 0
                        ? `${list.length} ${list.length === 1 ? 'documento' : 'documentos'} en esta página`
                        : undefined
                    }
                  />
                )}
            </>
          )}
        </section>
      </main>
      {upload &&
        (isNative() ? (
          <NativeDocumentUpload
            close={() => setUpload(false)}
            changed={() => reload((value) => value + 1)}
          />
        ) : (
          <Upload
            context={context}
            folders={folders}
            selected={current}
            admin={admin}
            close={() => setUpload(false)}
            changed={() => reload((value) => value + 1)}
            organize={(importBatch) =>
              navigate(`/organize?batch=${importBatch}&review=1`)
            }
          />
        ))}
      {folderDialog && (
        <Dialog
          title={folderDialog === 'new' ? 'Crear carpeta' : 'Editar carpeta'}
          onClose={() => setFolderDialog(undefined)}
          confirmUnsaved
        >
          <form className="documents-form" onSubmit={saveFolder}>
            <InputField
              name="name"
              label="Nombre"
              error={folderErrors.name}
              required
              maxLength={120}
              defaultValue={folderDialog === 'edit' ? active?.name : undefined}
            />
            <InputField
              name="description"
              label="Descripción (opcional)"
              error={folderErrors.description}
              maxLength={2048}
              defaultValue={
                folderDialog === 'edit'
                  ? (active?.description ?? '')
                  : undefined
              }
            />
            <label>
              Ubicación{' '}
              <select
                name="parentId"
                defaultValue={
                  folderDialog === 'edit' ? (active?.parentId ?? '') : current
                }
              >
                {admin && <option value="">Biblioteca</option>}
                {folders
                  .filter(
                    (folder) =>
                      folder.canOrganize &&
                      (folderDialog === 'new' || folder.id !== active?.id),
                  )
                  .map((folder) => (
                    <option value={folder.id} key={folder.id}>
                      {folder.name}
                    </option>
                  ))}
              </select>
            </label>
            <FieldHelp
              label="ubicación"
              text="Elige la carpeta que contendrá esta carpeta. Biblioteca la coloca en el nivel principal. La ubicación influye en el acceso heredado."
            />
            {error && <Feedback error>{error}</Feedback>}
            <Button disabled={busy}>
              {folderDialog === 'new' ? 'Crear carpeta' : 'Guardar cambios'}
            </Button>
          </form>
        </Dialog>
      )}
      {impact && active && (
        <Dialog
          title={`Retirar ${active.name}`}
          onClose={() => setImpact(undefined)}
        >
          <p>
            La carpeta contiene {impact.folders} subcarpetas y{' '}
            {impact.documents} documentos. Podrás restaurar la rama desde
            Papelera con sus permisos y originales.
          </p>
          {error && <Feedback error>{error}</Feedback>}
          <Button
            variant="danger"
            disabled={busy}
            onClick={() =>
              void mutate(async () => {
                await api.documents(
                  `/folders/${active.id}/retire`,
                  json('POST', impact),
                );
                setImpact(undefined);
                setParams({ view: 'trash' });
              }, 'Carpeta retirada.')
            }
          >
            Retirar carpeta
          </Button>
        </Dialog>
      )}
    </div>
  );
}

import { DocumentFilters } from './components/pages/library/DocumentFilters';
import { ApiError } from '@photos/api-client';
import type { DocumentFolder, DocumentPage } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { EmptyState } from '@photos/ui/EmptyState';
import { Feedback } from '@photos/ui/Feedback';
import { FieldHelp } from '@photos/ui/FieldHelp';
import { showFieldErrors } from '@photos/ui/formFeedback';
import { Icon } from '@photos/ui/Icon';
import { InputField } from '@photos/ui/InputField';
import { Pagination } from '@photos/ui/Pagination';
import { Panel } from '@photos/ui/Panel';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, json, message } from './api';
import { Upload } from './Upload';

import { DocumentCard } from './components/pages/library/DocumentCard';
import { LibraryHome } from './components/pages/library/LibraryHome';
import {
  LibraryNavigation,
  navigation,
} from './components/pages/library/LibraryNavigation';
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
  const [page, setPage] = useState<DocumentPage>();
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
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [selected, setSelected] = useState<string[]>([]);
  const [batch, setBatch] = useState<
    'move' | 'archive' | 'unarchive' | 'trash' | 'organized'
  >();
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
  // The start page replaces the flat list only when nothing narrows the library.
  const start = view === 'library' && !bound;
  // biome-ignore lint/correctness/useExhaustiveDependencies: Mutations reload the current query.
  useEffect(() => {
    const controller = new AbortController();
    setPage(undefined);
    setSelected([]);
    setError('');
    void Promise.all([
      api.documents<DocumentFolder[]>('/folders', {}, controller.signal),
      api.documents<DocumentPage>(`?${bound}`, {}, controller.signal),
      admin && view === 'trash'
        ? api.documents<{ id: string; name: string }[]>(
            '/folders/retired',
            {},
            controller.signal,
          )
        : Promise.resolve([]),
    ]).then(
      ([nextFolders, nextPage, removed]) => {
        if (!controller.signal.aborted) {
          setFolders(nextFolders);
          setPage(nextPage);
          setRetired(removed);
        }
      },
      (failure) => {
        if (!controller.signal.aborted) setError(message(failure));
      },
    );
    return () => controller.abort();
  }, [bound, revision, admin, view]);
  function select(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'offset') next.delete('offset');
    setParams(next);
  }
  async function mutate(
    work: () => Promise<unknown>,
    feedback: string,
    form?: HTMLFormElement,
  ) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
      setNotice(feedback);
      reload((value) => value + 1);
      setFolderDialog(undefined);
      setBatch(undefined);
    } catch (failure) {
      if (form && failure instanceof ApiError && failure.issues?.length)
        setFolderErrors(showFieldErrors(form, failure.issues));
      else setError(message(failure));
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
  function applyBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const changes =
      batch === 'move'
        ? { folderId: data.get('folderId') }
        : batch === 'organized'
          ? { organization: 'organized' }
          : { action: batch };
    void mutate(
      () => api.documents('/batch', json('PATCH', { ids: selected, changes })),
      'Selección actualizada.',
    );
  }
  const heading = query
    ? `Resultados para «${query}»`
    : (active?.name ??
      navigation.find(([key]) => key === view)?.[1] ??
      'Documentos');
  const list = page?.items ?? [];
  return (
    <div className="documents-layout">
      <LibraryNavigation
        folders={folders}
        ancestors={ancestors}
        current={current}
        view={view}
        admin={admin}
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
            <h1>{heading}</h1>
            {active?.description && <p>{active.description}</p>}
          </div>
          <div className="documents-actions">
            {(admin || active?.canOrganize) && (
              <Button
                variant="secondary"
                onClick={() => setFolderDialog('new')}
              >
                <Icon name="plus" />
                Carpeta
              </Button>
            )}
            {active?.canOrganize && (admin || active.parentId) && (
              <Button
                variant="secondary"
                onClick={() => setFolderDialog('edit')}
              >
                Editar carpeta
              </Button>
            )}
            {admin && active && (
              <Button
                variant="subtle"
                disabled={busy}
                onClick={() => {
                  void api
                    .documents<{ folders: number; documents: number }>(
                      `/folders/${active.id}/impact`,
                    )
                    .then(setImpact, (failure) => setError(message(failure)));
                }}
              >
                Retirar carpeta
              </Button>
            )}
            <Button disabled={!folders.length} onClick={() => setUpload(true)}>
              <Icon name="upload" />
              Subir
            </Button>
          </div>
        </div>
        {start && error && <Feedback error>{error}</Feedback>}
        {start && notice && <Feedback>{notice}</Feedback>}
        {start && <LibraryHome folders={folders} revision={revision} />}
        {view === 'library' && !query && !start && children.length > 0 && (
          <section>
            <h2>Carpetas</h2>
            <div className="documents-folders">
              {children.map((folder) => (
                <Link
                  className="documents-folder"
                  key={folder.id}
                  to={`/?folder=${folder.id}`}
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
        <section hidden={start}>
          <div className="documents-toolbar">
            <h2>
              {view === 'library' && !query
                ? current
                  ? 'En esta carpeta'
                  : 'Todos los documentos'
                : 'Resultados'}
            </h2>
            <div className="documents-actions">
              <label>
                Orden{' '}
                <select
                  value={params.get('order') ?? 'recent'}
                  onChange={(event) =>
                    select('order', event.currentTarget.value)
                  }
                >
                  <option value="recent">Fecha de carga</option>
                  <option value="name">Nombre</option>
                  <option value="size">Tamaño</option>
                </select>
              </label>
              <fieldset className="documents-actions documents-presentation">
                <legend className="visually-hidden">Presentación</legend>
                <Button
                  variant="secondary"
                  aria-pressed={layout === 'grid'}
                  onClick={() => setLayout('grid')}
                >
                  Cuadrícula
                </Button>
                <Button
                  variant="secondary"
                  aria-pressed={layout === 'list'}
                  onClick={() => setLayout('list')}
                >
                  Lista
                </Button>
              </fieldset>
            </div>
          </div>
          <DocumentFilters params={params} setParams={setParams} />
          {error && <Feedback error>{error}</Feedback>}
          {notice && <Feedback>{notice}</Feedback>}
          {!page && !error && <Feedback>Cargando documentos…</Feedback>}
          {page && list.length === 0 && (
            <EmptyState
              title={
                query
                  ? 'No encontramos documentos'
                  : 'Todavía no hay documentos en esta vista'
              }
              description={
                query
                  ? 'Prueba otra palabra o elimina algún filtro.'
                  : (emptyDescriptions[view] ?? emptyDescriptions.library)
              }
            />
          )}
          {selected.length > 0 && (
            <div className="documents-selection documents-actions">
              <strong>{selected.length} seleccionados</strong>
              <Button variant="secondary" onClick={() => setBatch('move')}>
                Mover
              </Button>
              {[
                'library',
                'recent',
                'favorites',
                'expiring',
                'archive',
              ].includes(view) && (
                <Button
                  variant="secondary"
                  onClick={() =>
                    setBatch(view === 'archive' ? 'unarchive' : 'archive')
                  }
                >
                  {view === 'archive' ? 'Desarchivar' : 'Archivar'}
                </Button>
              )}
              {list.some(
                (item) => item.canOrganize && item.organization !== 'organized',
              ) && (
                <Button
                  variant="secondary"
                  onClick={() => setBatch('organized')}
                >
                  Marcar como organizados
                </Button>
              )}
              {admin && (
                <Button variant="danger" onClick={() => setBatch('trash')}>
                  Enviar a Papelera
                </Button>
              )}
              <Button variant="subtle" onClick={() => setSelected([])}>
                Quitar selección
              </Button>
            </div>
          )}
          <ul className={`documents-items documents-${layout}`}>
            {list.map((item, index) => (
              <DocumentCard
                key={item.id}
                item={item}
                admin={admin}
                from={`/?${bound}`}
                previous={list[index - 1]?.id}
                next={list[index + 1]?.id}
                checked={selected.includes(item.id)}
                selectionFull={selected.length >= 100}
                select={(checked) =>
                  setSelected((previous) =>
                    checked
                      ? [...previous, item.id]
                      : previous.filter((id) => id !== item.id),
                  )
                }
                toggleFavorite={() =>
                  void mutate(
                    () =>
                      api.documents(
                        `/${item.id}`,
                        json('PATCH', { favorite: !item.favorite }),
                      ),
                    'Favoritos actualizados.',
                  )
                }
              />
            ))}
          </ul>
          <Pagination
            offset={Number(params.get('offset')) || 0}
            nextOffset={page?.nextOffset ?? null}
            onPage={(value) => select('offset', String(value))}
            summary={`${list.length} documentos en esta página`}
          />
        </section>
      </main>
      {upload && (
        <Upload
          context={context}
          folders={folders}
          selected={current}
          close={() => setUpload(false)}
          changed={() => reload((value) => value + 1)}
          organize={(importBatch) =>
            navigate(`/organize?batch=${importBatch}&review=1`)
          }
        />
      )}
      {folderDialog && (
        <Dialog
          title={folderDialog === 'new' ? 'Nueva carpeta' : 'Editar carpeta'}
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
              label="Descripción"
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
            <Button disabled={busy}>Guardar</Button>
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
      {batch && (
        <Dialog
          title={
            {
              move: 'Mover documentos',
              archive: 'Archivar documentos',
              unarchive: 'Desarchivar documentos',
              trash: 'Enviar a Papelera',
              organized: 'Marcar como organizados',
            }[batch]
          }
          onClose={() => setBatch(undefined)}
        >
          <form className="documents-form" onSubmit={applyBatch}>
            {batch === 'move' ? (
              <label>
                Destino
                <select name="folderId" required defaultValue="">
                  <option value="">Selecciona una carpeta</option>
                  {folders
                    .filter((folder) => folder.canOrganize)
                    .map((folder) => (
                      <option value={folder.id} key={folder.id}>
                        {folder.name}
                      </option>
                    ))}
                </select>
              </label>
            ) : batch === 'organized' ? (
              <p>
                Los {selected.length} documentos seleccionados saldrán de la
                bandeja de entrada. Su carpeta y sus datos no cambian.
              </p>
            ) : batch === 'trash' ? (
              <p>
                Enviarás {selected.length} documentos a Papelera. Puedes
                recuperarlos desde allí.
              </p>
            ) : (
              <p>La selección contiene {selected.length} documentos.</p>
            )}
            {error && <Feedback error>{error}</Feedback>}
            <Button disabled={busy}>Confirmar</Button>
          </form>
        </Dialog>
      )}
    </div>
  );
}

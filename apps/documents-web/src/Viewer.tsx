import { ApiError } from '@photos/api-client';
import type {
  DocumentFolder,
  DocumentHistory,
  DocumentItem,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { showFieldErrors } from '@photos/ui/formFeedback';
import { Icon } from '@photos/ui/Icon';
import { InputField } from '@photos/ui/InputField';
import { Panel } from '@photos/ui/Panel';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api, json, message } from './api';
import { format, sizeLabel } from './documentLabels';
import { TextPreview } from './TextPreview';

const events: Record<string, string> = {
  uploaded: 'Documento incorporado',
  contributed: 'Aportación enviada',
  edited: 'Datos editados',
  moved: 'Documento movido',
  favorited: 'Añadido a Favoritos',
  unfavorited: 'Retirado de Favoritos',
  archive: 'Documento archivado',
  unarchive: 'Documento desarchivado',
  trash: 'Enviado a Papelera',
  restore: 'Documento recuperado',
  approve: 'Aportación aprobada',
  reject: 'Aportación rechazada',
  retry: 'Preparación solicitada',
  'request-removal': 'Eliminación solicitada',
  'approve-removal': 'Eliminación aprobada',
  'reject-removal': 'Eliminación rechazada',
};

function DocumentView({ id, admin }: { id: string; admin: boolean }) {
  const { state } = useLocation() as {
    state?: { from?: string; previous?: string; next?: string };
  };
  const [item, setItem] = useState<DocumentItem>();
  const [revision, reload] = useState(0);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(false);
  const [folders, setFolders] = useState<DocumentFolder[]>([]);
  const [confirm, setConfirm] = useState<{ action: string; title: string }>();
  const [seeHistory, setSeeHistory] = useState(false);
  const [history, setHistory] = useState<DocumentHistory[]>([]);
  const [preview, setPreview] = useState<{ content: string }>();
  const frame = useRef<HTMLDivElement>(null);
  const from = state?.from ?? '/';
  // biome-ignore lint/correctness/useExhaustiveDependencies: Processing and mutations refresh the current document.
  useEffect(() => {
    const active = new AbortController();
    void api.documents<DocumentItem>(`/${id}`, {}, active.signal).then(
      (value) => {
        if (!active.signal.aborted) setItem(value);
      },
      (failure) => {
        if (!active.signal.aborted) {
          setItem(undefined);
          setError(message(failure));
        }
      },
    );
    return () => active.abort();
  }, [id, revision]);
  useEffect(() => {
    if (item?.processing !== 'pending' && item?.processing !== 'queued') return;
    const timer = setInterval(() => reload((value) => value + 1), 4000);
    return () => clearInterval(timer);
  }, [item?.processing]);
  useEffect(() => {
    if (
      item?.processing !== 'ready' ||
      item.trashed ||
      !['text/plain', 'text/csv'].includes(item.mime)
    )
      return;
    if (item.state !== 'published' && !(admin && item.state === 'pending'))
      return;
    const request = new AbortController();
    void api
      .documents<{ content: string }>(`/${id}/text`, {}, request.signal)
      .then(
        (result) => {
          if (!request.signal.aborted) setPreview(result);
        },
        (failure) => {
          if (!request.signal.aborted) setError(message(failure));
        },
      );
    return () => request.abort();
  }, [admin, id, item]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: History follows document mutations.
  useEffect(() => {
    if (!edit && !seeHistory) return;
    const active = new AbortController();
    const tasks = [
      edit
        ? api
            .documents<DocumentFolder[]>('/folders', {}, active.signal)
            .then(setFolders)
        : Promise.resolve(),
      seeHistory
        ? api
            .documents<DocumentHistory[]>(`/${id}/history`, {}, active.signal)
            .then(setHistory)
        : Promise.resolve(),
    ];
    void Promise.all(tasks).catch((failure) => {
      if (!active.signal.aborted) setError(message(failure));
    });
    return () => active.abort();
  }, [id, edit, seeHistory, revision]);
  const pages =
    item &&
    !item.trashed &&
    (item.state === 'published' || (admin && item.state === 'pending'))
      ? (item.pageCount ?? 0)
      : 0;
  const changePage = (step: number) =>
    setPage((value) => Math.max(1, Math.min(pages, value + step)));
  async function change(input: unknown, form?: HTMLFormElement) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.documents(`/${id}`, json('PATCH', input));
      setEdit(false);
      setConfirm(undefined);
      reload((value) => value + 1);
    } catch (failure) {
      if (form && failure instanceof ApiError && failure.issues?.length)
        setFieldErrors(showFieldErrors(form, failure.issues));
      else setError(message(failure));
    } finally {
      setBusy(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    const form = new FormData(event.currentTarget);
    const folderId = form.get('folderId');
    void change(
      {
        name: form.get('name'),
        description: form.get('description'),
        documentDate: form.get('documentDate') || null,
        tags: String(form.get('tags') ?? '')
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        ...(folderId && folderId !== item?.folderId ? { folderId } : {}),
      },
      event.currentTarget,
    );
  }
  if (!item)
    return (
      <main className="documents-loading" id="documents-main">
        {error ? (
          <Feedback error>{error}</Feedback>
        ) : (
          <Feedback>Cargando documento…</Feedback>
        )}
        <Link to={from}>Volver a la biblioteca</Link>
      </main>
    );
  const original = item.state === 'published' && !item.trashed;
  const canDownload =
    original || (admin && item.state === 'pending' && !item.trashed);
  return (
    <main className="documents-viewer" id="documents-main">
      <div className="documents-heading">
        <div>
          <Link to={from}>
            <Icon name="back" /> Biblioteca
          </Link>
          <h1>{item.name}</h1>
          <p>
            {format(item)} · {sizeLabel(item.size)}
          </p>
        </div>
        <div className="documents-actions">
          <a href="/auth/help/documents#leer-y-descargar">
            <Icon name="help" /> Ayuda del visor
          </a>
          {state?.previous && (
            <Link to={`/view/${state.previous}`} state={{ from, next: id }}>
              Documento anterior
            </Link>
          )}
          {state?.next && (
            <Link to={`/view/${state.next}`} state={{ from, previous: id }}>
              Documento siguiente
            </Link>
          )}
          {canDownload && (
            <a
              className="documents-download"
              href={api.documentUrl(id, 'original')}
              download
            >
              <Icon name="download" /> Descargar original
            </a>
          )}
        </div>
      </div>
      {error && <Feedback error>{error}</Feedback>}
      <div className="documents-reader">
        <div className="documents-reader-main">
          <div className="documents-page-tools documents-actions">
            {pages > 0 && (
              <>
                <Button
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => changePage(-1)}
                  aria-label="Página anterior"
                >
                  <Icon name="previous" />
                </Button>
                <span aria-live="polite">
                  Página {page} de {pages}
                </span>
                <Button
                  variant="secondary"
                  disabled={page >= pages}
                  onClick={() => changePage(1)}
                  aria-label="Página siguiente"
                >
                  <Icon name="next" />
                </Button>
                <label>
                  Zoom{' '}
                  <select
                    value={zoom}
                    onChange={(event) =>
                      setZoom(Number(event.currentTarget.value))
                    }
                  >
                    <option value="75">75 %</option>
                    <option value="100">Ajustar al ancho</option>
                    <option value="125">125 %</option>
                    <option value="150">150 %</option>
                    <option value="200">200 %</option>
                  </select>
                </label>
                <label>
                  Página{' '}
                  <input
                    type="number"
                    min={1}
                    max={pages}
                    value={page}
                    onChange={(event) => {
                      const target = event.currentTarget.valueAsNumber;
                      if (Number.isFinite(target))
                        setPage(
                          Math.max(1, Math.min(pages, Math.trunc(target))),
                        );
                    }}
                    style={{ inlineSize: '6rem' }}
                  />
                </label>
                <Button
                  variant="secondary"
                  onClick={() => {
                    void frame.current
                      ?.requestFullscreen()
                      .catch(() => undefined);
                  }}
                >
                  Pantalla completa
                </Button>
              </>
            )}
          </div>
          <div className="documents-paper" ref={frame}>
            {pages > 0 ? (
              <section
                aria-label="Vista previa del documento"
                // biome-ignore lint/a11y/noNoninteractiveTabindex: The named reader region supports keyboard paging.
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                    event.preventDefault();
                    changePage(event.key === 'ArrowRight' ? 1 : -1);
                  }
                }}
              >
                <img
                  src={api.documentUrl(id, `pages/${page}`)}
                  alt={`Página ${page} de ${item.name}`}
                  width={`${zoom}%`}
                />
              </section>
            ) : preview ? (
              <TextPreview
                content={preview.content}
                csv={item.mime === 'text/csv'}
              />
            ) : (
              <div className="documents-preview-state">
                <Icon name="archive" />
                <strong>{format(item)}</strong>
                {item.processing === 'failed' ? (
                  <p>
                    No pudimos preparar la vista previa. El documento está
                    guardado.
                  </p>
                ) : item.processing === 'ready' ? (
                  <p>Este documento se puede consultar al descargarlo.</p>
                ) : (
                  <p>Estamos preparando el documento.</p>
                )}
                {item.processing === 'failed' &&
                  item.canOrganize &&
                  !item.trashed && (
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void change({ action: 'retry' })}
                    >
                      Reintentar
                    </Button>
                  )}
              </div>
            )}
          </div>
        </div>
        <Panel>
          <h2>Información</h2>
          <p>Original conservado.</p>
          {item.textStatus === 'complete' && (
            <p>Texto indexado completamente.</p>
          )}
          {item.textStatus === 'partial' && (
            <p>
              Texto indexado parcialmente. La búsqueda cubre solo la parte
              procesada.
            </p>
          )}
          {item.textStatus === 'unavailable' && (
            <p>Texto sin indexar. Puedes descargar el original.</p>
          )}
          {!!item.totalPages && item.totalPages > pages && pages > 0 && (
            <p>
              Vista previa de {pages} de {item.totalPages} páginas.
            </p>
          )}
          {pages > 0 &&
            item.canOrganize &&
            (item.textStatus === 'partial' ||
              item.textStatus === 'unavailable') && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void change({ action: 'retry' })}
              >
                Reintentar procesamiento
              </Button>
            )}
          <dl className="documents-facts">
            <dt>Nombre original</dt>
            <dd>{item.originalName}</dd>
            <dt>Incorporado</dt>
            <dd>{new Date(item.createdAt).toLocaleDateString('es')}</dd>
            {item.documentDate && (
              <>
                <dt>Fecha documental</dt>
                <dd>{item.documentDate}</dd>
              </>
            )}
            {item.sourcePath && (
              <>
                <dt>Procedencia</dt>
                <dd>{item.sourcePath}</dd>
              </>
            )}
          </dl>
          {item.description && <p>{item.description}</p>}
          {item.tags.length > 0 && (
            <ul className="documents-tags">
              {item.tags.map((tag) => (
                <li key={tag}>
                  <Link to={`/?tag=${encodeURIComponent(tag)}`}>{tag}</Link>
                </li>
              ))}
            </ul>
          )}
          <div className="documents-form">
            {original && (
              <Button
                variant="secondary"
                aria-pressed={item.favorite}
                disabled={busy}
                onClick={() => void change({ favorite: !item.favorite })}
              >
                <Icon name="favorite" />
                {item.favorite ? 'Quitar de Favoritos' : 'Añadir a Favoritos'}
              </Button>
            )}
            {item.canOrganize && !item.trashed && (
              <Button variant="secondary" onClick={() => setEdit(true)}>
                Editar datos y destino
              </Button>
            )}
            {item.canOrganize && original && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void change({
                    action: item.archived ? 'unarchive' : 'archive',
                  })
                }
              >
                {item.archived ? 'Desarchivar' : 'Archivar'}
              </Button>
            )}
            {admin && item.state === 'pending' && (
              <div className="documents-actions">
                <Button
                  disabled={busy}
                  onClick={() => void change({ action: 'approve' })}
                >
                  Aprobar aportación
                </Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    setConfirm({
                      action: 'reject',
                      title: 'Rechazar aportación',
                    })
                  }
                >
                  Rechazar
                </Button>
              </div>
            )}
            {admin && item.trashed && (
              <Button
                disabled={busy}
                onClick={() => void change({ action: 'restore' })}
              >
                Restaurar
              </Button>
            )}
            {original && (
              <Button
                variant="danger"
                onClick={() =>
                  setConfirm({
                    action: admin ? 'trash' : 'request-removal',
                    title: admin
                      ? 'Enviar a Papelera'
                      : 'Solicitar eliminación',
                  })
                }
              >
                {admin ? 'Enviar a Papelera' : 'Solicitar eliminación'}
              </Button>
            )}
            {admin && from.includes('view=removals') && (
              <div className="documents-actions">
                <Button
                  variant="danger"
                  onClick={() =>
                    setConfirm({
                      action: 'approve-removal',
                      title: 'Aprobar eliminación',
                    })
                  }
                >
                  Aprobar eliminación
                </Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    setConfirm({
                      action: 'reject-removal',
                      title: 'Rechazar eliminación',
                    })
                  }
                >
                  Rechazar solicitud
                </Button>
              </div>
            )}
            <Button
              variant="subtle"
              aria-expanded={seeHistory}
              onClick={() => setSeeHistory(!seeHistory)}
            >
              Historial
            </Button>
          </div>
          {seeHistory && (
            <ul className="documents-history">
              {history.map((entry, index) => (
                <li key={`${entry.createdAt}-${index}`}>
                  <strong>
                    {events[entry.action] ?? 'Documento actualizado'}
                  </strong>
                  <span>
                    {entry.actor ?? 'Cuenta'}
                    {entry.actor !== entry.effective && entry.effective
                      ? ` · como ${entry.effective}`
                      : ''}
                  </span>
                  <time dateTime={entry.createdAt}>
                    {new Date(entry.createdAt).toLocaleString('es')}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      {edit && (
        <Dialog
          title="Editar documento"
          onClose={() => setEdit(false)}
          confirmUnsaved
        >
          <form className="documents-form" onSubmit={save}>
            <InputField
              name="name"
              label="Nombre"
              error={fieldErrors.name}
              required
              maxLength={255}
              defaultValue={item.name}
            />
            <InputField
              name="description"
              label="Descripción"
              error={fieldErrors.description}
              maxLength={2048}
              defaultValue={item.description}
            />
            <InputField
              name="tags"
              label="Etiquetas separadas por comas"
              error={fieldErrors.tags}
              help="Usa palabras que ayuden a encontrar el documento, como vivienda, electricidad o garantía."
              defaultValue={item.tags.join(', ')}
            />
            <InputField
              name="documentDate"
              type="date"
              label="Fecha documental"
              error={fieldErrors.documentDate}
              help="Usa la fecha que figura en el documento, por ejemplo, la de emisión de una factura. Puedes dejarla vacía si no la conoces."
              defaultValue={item.documentDate ?? ''}
            />
            <label>
              Carpeta{' '}
              <select
                name="folderId"
                defaultValue={item.folderId}
                key={folders.length}
              >
                {folders
                  .filter((folder) => folder.canOrganize)
                  .map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
              </select>
            </label>
            {error && <Feedback error>{error}</Feedback>}
            <Button disabled={busy}>Guardar</Button>
          </form>
        </Dialog>
      )}
      {confirm && (
        <Dialog title={confirm.title} onClose={() => setConfirm(undefined)}>
          <p>
            Confirma el cambio para <strong>{item.name}</strong>.
          </p>
          {error && <Feedback error>{error}</Feedback>}
          <Button
            type="button"
            disabled={busy}
            onClick={() => void change({ action: confirm.action })}
          >
            Confirmar
          </Button>
        </Dialog>
      )}
    </main>
  );
}

export function Viewer({ admin }: { admin: boolean }) {
  const { id } = useParams();
  return id ? <DocumentView id={id} admin={admin} key={id} /> : null;
}

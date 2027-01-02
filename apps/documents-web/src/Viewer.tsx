import { ApiError } from '@photos/api-client';
import {
  annexKindLabel,
  type DocumentFolder,
  type DocumentHistory,
  type DocumentItem,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { showFieldErrors } from '@photos/ui/formFeedback';
import { Icon } from '@photos/ui/Icon';
import { InputField } from '@photos/ui/InputField';
import { Panel } from '@photos/ui/Panel';
import { StatusBadge } from '@photos/ui/StatusBadge';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api, json, message } from './api';
import {
  ExpiryBadge,
  expiryDate,
} from './components/pages/library/ExpiryBadge';
import { neighbours } from './components/pages/library/navigationMemory';
import { DocumentActions } from './components/pages/viewer/DocumentActions';
import { DocumentAnnexes } from './components/pages/viewer/DocumentAnnexes';
import { DocumentPreview } from './components/pages/viewer/DocumentPreview';
import { ExpiryReminder } from './components/pages/viewer/ExpiryReminder';
import { DocumentDownload } from './components/views/DocumentDownload';
import { format, organizationLabels, sizeLabel } from './documentLabels';
import { RelatedDocuments } from './RelatedDocuments';

const events: Record<string, string> = {
  link_add: 'Relación añadida',
  link_edit: 'Relación actualizada',
  link_remove: 'Relación retirada',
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
  'organization-organized': 'Marcado como organizado',
  'organization-skipped': 'Omitido al organizar',
  'organization-pending': 'Devuelto a la bandeja de entrada',
  'annex-added': 'Anexo añadido',
  'annex-edited': 'Anexo editado',
  'annex-reordered': 'Anexos reordenados',
  'annex-unlinked': 'Anexo desvinculado',
  'annex-detached': 'Anexo convertido en documento independiente',
};

/** Explains what happens to annexes before a state change is confirmed. */
function annexNote(action: string, item: DocumentItem) {
  const count = item.annexCount ?? 0;
  const annexes = count === 1 ? 'Su anexo' : `Sus ${count} anexos`;
  if (item.annexOf) {
    if (action === 'trash' || action === 'approve-removal')
      return `Es un anexo de «${item.parentName ?? 'otro documento'}». Dejará de aparecer en él mientras esté en la papelera. Si lo restauras y el documento principal ya no está disponible, quedará como documento independiente.`;
    return '';
  }
  if (!count) return '';
  if (action === 'trash' || action === 'approve-removal')
    return `${annexes} ${count === 1 ? 'queda oculto' : 'quedan ocultos'} con el documento y ${count === 1 ? 'vuelve' : 'vuelven'} al restaurarlo. No se elimina ningún archivo.`;
  if (action === 'archive')
    return `${annexes} ${count === 1 ? 'sigue unido' : 'siguen unidos'} al documento y ${count === 1 ? 'se consulta' : 'se consultan'} desde Archivados.`;
  if (action === 'unarchive' || action === 'restore')
    return `${annexes} ${count === 1 ? 'vuelve' : 'vuelven'} a verse con el documento.`;
  return '';
}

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
  // The library remembers every loaded document, so navigation crosses pages and periods.
  const remembered = neighbours(from, id);
  const siblings =
    'previous' in remembered
      ? remembered
      : { previous: state?.previous, next: state?.next };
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
    if (edit) return;
    if (item?.processing !== 'pending' && item?.processing !== 'queued') return;
    const timer = setInterval(() => reload((value) => value + 1), 4000);
    return () => clearInterval(timer);
  }, [item?.processing, edit]);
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
  useEffect(() => {
    if (!edit && !seeHistory) return;
    const active = new AbortController();
    const tasks = [
      edit && !folders.length
        ? Promise.all([
            api.documents<DocumentFolder[]>('/folders', {}, active.signal),
            api.documents<DocumentItem>(`/${id}`, {}, active.signal),
          ]).then(([available, fresh]) => {
            if (active.signal.aborted) return;
            if (!fresh.canOrganize || fresh.trashed) {
              setEdit(false);
              setError('Ya no puedes editar este documento.');
              return;
            }
            setItem(fresh);
            setFolders(available);
          })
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
  }, [id, edit, seeHistory, folders.length]);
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
    const updates = {
      ...(form.get('name') !== item?.name ? { name: form.get('name') } : {}),
      ...(form.get('description') !== item?.description
        ? { description: form.get('description') }
        : {}),
      ...(form.get('documentDate') !== (item?.documentDate ?? '')
        ? { documentDate: form.get('documentDate') || null }
        : {}),
      ...(form.get('expiresOn') !== (item?.expiresOn ?? '')
        ? { expiresOn: form.get('expiresOn') || null }
        : {}),
      ...(form.get('tags') !== item?.tags.join(', ')
        ? {
            tags: String(form.get('tags') ?? '')
              .split(',')
              .map((tag) => tag.trim())
              .filter(Boolean),
          }
        : {}),
      ...(folderId && folderId !== item?.folderId ? { folderId } : {}),
    };
    if (!Object.keys(updates).length) {
      setEdit(false);
      return;
    }
    const issued = String(form.get('documentDate') ?? '');
    const expires = String(form.get('expiresOn') ?? '');
    if (issued && expires && expires < issued) {
      setFieldErrors(
        showFieldErrors(event.currentTarget, [
          {
            path: ['expiresOn'],
            message:
              'La fecha de vencimiento debe ser igual o posterior a la fecha del documento. Corrígela o deja el campo vacío.',
          },
        ]),
      );
      return;
    }
    void change(updates, event.currentTarget);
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
      <div className="documents-heading documents-viewer-heading">
        <div>
          <Link className="documents-back" to={from}>
            <Icon name="back" /> Biblioteca
          </Link>
          <h1>{item.name}</h1>
          <p>
            {format(item)} · {sizeLabel(item.size)}
          </p>
        </div>
        <div className="documents-actions documents-viewer-tools">
          {(siblings.previous || siblings.next) && (
            <nav
              className="documents-viewer-siblings"
              aria-label="Documentos cercanos"
            >
              {siblings.previous && (
                <Link
                  to={`/view/${siblings.previous}`}
                  state={{ from, next: id }}
                  aria-label="Documento anterior"
                  title="Documento anterior"
                >
                  <Icon name="previous" />
                  <span>Anterior</span>
                </Link>
              )}
              {siblings.next && (
                <Link
                  to={`/view/${siblings.next}`}
                  state={{ from, previous: id }}
                  aria-label="Documento siguiente"
                  title="Documento siguiente"
                >
                  <span>Siguiente</span>
                  <Icon name="next" />
                </Link>
              )}
            </nav>
          )}
          <a
            className="documents-viewer-help"
            href="/auth/help/documents#leer-y-descargar"
            aria-label="Ayuda del visor"
            title="Ayuda del visor"
          >
            <Icon name="help" />
          </a>
          {canDownload && (
            <DocumentDownload
              id={id}
              className="documents-download"
              fileName={item.originalName}
              mimeType={item.mime}
              share
            >
              <Icon name="download" /> Descargar original
            </DocumentDownload>
          )}
        </div>
      </div>
      {error && <Feedback error>{error}</Feedback>}
      {item.annexOf && (
        <p className="document-annex-banner" role="note">
          <Icon name="attach" /> Anexo
          {item.annexKind ? ` (${annexKindLabel(item)})` : ''} de{' '}
          <Link to={`/view/${item.annexOf}`} state={{ from }}>
            {item.parentName ?? 'el documento principal'}
          </Link>
        </p>
      )}
      <div className="documents-reader">
        <DocumentPreview
          id={id}
          item={item}
          pages={pages}
          page={page}
          zoom={zoom}
          setZoom={setZoom}
          setPage={setPage}
          changePage={changePage}
          frame={frame}
          preview={preview}
          busy={busy}
          change={change}
        />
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
            <dt>Vencimiento</dt>
            <dd>
              {item.expiresOn ? (
                <>
                  {expiryDate(item.expiresOn)}{' '}
                  <ExpiryBadge date={item.expiresOn} />
                </>
              ) : (
                'Sin fecha de vencimiento'
              )}
            </dd>
            {item.organization && item.state === 'published' && (
              <>
                <dt>Organización</dt>
                <dd>
                  <StatusBadge
                    tone={
                      item.organization === 'organized' ? 'success' : 'warning'
                    }
                  >
                    {organizationLabels[item.organization]}
                  </StatusBadge>
                </dd>
              </>
            )}
            {item.sourcePath && (
              <>
                <dt>Procedencia</dt>
                <dd>{item.sourcePath}</dd>
              </>
            )}
          </dl>
          <ExpiryReminder item={item} />
          {item.canOrganize &&
            item.state === 'published' &&
            !item.trashed &&
            item.organization &&
            item.organization !== 'organized' && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void change({ organization: 'organized' })}
              >
                Marcar como organizado
              </Button>
            )}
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
          {original && !item.annexOf && (
            <RelatedDocuments id={id} canEdit={item.canOrganize} />
          )}
          <DocumentActions
            item={item}
            admin={admin}
            original={original}
            busy={busy}
            change={change}
            setEdit={(value) => {
              setFolders([]);
              setError('');
              setFieldErrors({});
              setEdit(value);
            }}
            setConfirm={setConfirm}
            from={from}
            seeHistory={seeHistory}
            setSeeHistory={setSeeHistory}
          />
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
      {original && !item.annexOf && (
        <DocumentAnnexes
          parent={item}
          admin={admin}
          from={from}
          onChanged={() => reload((value) => value + 1)}
        />
      )}
      {edit && (
        <Dialog
          title="Editar documento"
          onClose={() => setEdit(false)}
          confirmUnsaved
        >
          {!folders.some((folder) => folder.id === item.folderId) ? (
            <p role="status">{error || 'Cargando datos y carpeta…'}</p>
          ) : (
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
                label="Descripción (opcional)"
                error={fieldErrors.description}
                maxLength={2048}
                defaultValue={item.description}
              />
              <InputField
                name="tags"
                label="Etiquetas (opcional)"
                error={fieldErrors.tags}
                help="Sepáralas con comas. Usa palabras que ayuden a encontrar el documento, como vivienda, electricidad o garantía."
                defaultValue={item.tags.join(', ')}
              />
              <InputField
                name="documentDate"
                type="date"
                label="Fecha del documento (opcional)"
                error={fieldErrors.documentDate}
                help="Usa la fecha que figura en el documento, por ejemplo, la de emisión de una factura. Déjala vacía si no la conoces."
                defaultValue={item.documentDate ?? ''}
              />
              <InputField
                name="expiresOn"
                type="date"
                label="Fecha de vencimiento (opcional)"
                error={fieldErrors.expiresOn}
                help="Para pasaportes, seguros, permisos o certificados. El documento aparecerá en Vencimientos y se marcará 60 días antes."
                defaultValue={item.expiresOn ?? ''}
              />
              {item.annexOf ? (
                <p>
                  Los anexos se guardan en la carpeta de su documento principal.
                </p>
              ) : (
                <label>
                  Carpeta{' '}
                  <select
                    name="folderId"
                    defaultValue={item.folderId}
                    key={folders.length}
                  >
                    {folders
                      .filter(
                        (folder) =>
                          folder.canOrganize || folder.id === item.folderId,
                      )
                      .map((folder) => (
                        <option key={folder.id} value={folder.id}>
                          {folder.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {error && <Feedback error>{error}</Feedback>}
              <div className="documents-form-actions">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setEdit(false)}
                >
                  Cancelar
                </Button>
                <Button disabled={busy}>Guardar cambios</Button>
              </div>
            </form>
          )}
        </Dialog>
      )}
      {confirm && (
        <Dialog title={confirm.title} onClose={() => setConfirm(undefined)}>
          <p>
            Confirma el cambio para <strong>{item.name}</strong>.
          </p>
          {annexNote(confirm.action, item) && (
            <p className="documents-muted">{annexNote(confirm.action, item)}</p>
          )}
          {error && <Feedback error>{error}</Feedback>}
          <div className="documents-form-actions">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConfirm(undefined)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant={
                ['trash', 'approve-removal', 'reject'].includes(confirm.action)
                  ? 'danger'
                  : undefined
              }
              disabled={busy}
              onClick={() => void change({ action: confirm.action })}
            >
              {confirm.title}
            </Button>
          </div>
        </Dialog>
      )}
    </main>
  );
}

export function Viewer({ admin }: { admin: boolean }) {
  const { id } = useParams();
  return id ? <DocumentView id={id} admin={admin} key={id} /> : null;
}

import {
  type DocumentPage,
  type DocumentRelation,
  relationLabels,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { FieldHelp } from '@photos/ui/FieldHelp';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, json, message } from './api';

const linkable = (
  item: DocumentPage['items'][number],
  id: string,
  links: DocumentRelation[],
) =>
  item.id !== id &&
  item.canOrganize &&
  !item.annexOf &&
  !links.some((row) => row.id === item.id);

export function RelatedDocuments({
  id,
  canEdit,
}: {
  id: string;
  canEdit: boolean;
}) {
  const path = `/${id}/links` as const;
  const [links, setLinks] = useState<DocumentRelation[]>([]);
  const [revision, reload] = useState(0);
  const [editor, setEditor] = useState<DocumentRelation | null>();
  const [query, search] = useState('');
  const [page, setPage] = useState<DocumentPage>();
  const [archived, setArchived] = useState(false);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    if (revision > 0) setError('');
    void api
      .documents<DocumentRelation[]>(path, {}, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setLinks(result);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setLinks([]);
          setError(message(reason));
        }
      });
    return () => controller.abort();
  }, [path, revision]);
  useEffect(() => {
    if (editor !== null) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void api
        .documents<DocumentPage>(
          `?${new URLSearchParams({ q: query.trim(), offset: String(offset), ...(archived ? { view: 'archive' } : {}) })}`,
          {},
          controller.signal,
        )
        .then((result) => {
          if (!controller.signal.aborted) setPage(result);
        })
        .catch((reason) => {
          if (!controller.signal.aborted) setError(message(reason));
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [editor, query, offset, archived]);
  function open(row: DocumentRelation | null | undefined) {
    setError('');
    search('');
    setArchived(false);
    setPage(undefined);
    setOffset(0);
    setEditor(row);
  }
  async function save(payload: unknown) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.documents(path, json('POST', payload));
      open(undefined);
      reload((value) => value + 1);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="document-relations">
      <div className="document-relations-title">
        <h3>Documentos relacionados</h3>
        <FieldHelp
          label="Documentos relacionados"
          text="Vincula otros documentos existentes en tu biblioteca sin duplicar sus archivos."
          inline
        />
      </div>
      {links.map((row) => (
        <article key={row.id}>
          <Link to={`/view/${row.id}`}>
            <span aria-hidden="true">
              {row.mime.includes('pdf')
                ? '📄'
                : row.mime.startsWith('image/')
                  ? '🖼️'
                  : '📎'}
            </span>{' '}
            {row.name}
          </Link>
          <p>{relationLabels[row.kind]}</p>
          {row.note && <p>{row.note}</p>}
          {row.editable && (
            <details>
              <summary>Opciones del vínculo</summary>
              <Button disabled={busy} onClick={() => open(row)}>
                Editar relación
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      '¿Retirar el vínculo con ' +
                        row.name +
                        '? Ambos documentos se conservan.',
                    )
                  )
                    void save({ action: 'remove', target: row.id });
                }}
              >
                Retirar relación
              </Button>
            </details>
          )}
        </article>
      ))}
      {canEdit && (
        <Button variant="secondary" disabled={busy} onClick={() => open(null)}>
          Relacionar documento
        </Button>
      )}
      {error && editor === undefined && <Feedback error>{error}</Feedback>}
      {editor !== undefined && (
        <Dialog
          title={editor ? 'Editar relación' : 'Relacionar documento'}
          onClose={() => {
            if (!busy) open(undefined);
          }}
        >
          <form
            className="documents-form"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void save({
                action: editor ? 'edit' : 'add',
                target: editor?.id ?? form.get('target'),
                kind: form.get('kind'),
                note: form.get('note'),
              });
            }}
          >
            {editor ? (
              <strong>{editor.name}</strong>
            ) : (
              <>
                <label>
                  Buscar por nombre, etiquetas o contenido
                  <input
                    type="search"
                    maxLength={120}
                    value={query}
                    onChange={(event) => {
                      setPage(undefined);
                      search(event.target.value);
                      setOffset(0);
                    }}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={archived}
                    onChange={(event) => {
                      setArchived(event.target.checked);
                      setPage(undefined);
                      setOffset(0);
                    }}
                  />{' '}
                  Buscar en archivados
                </label>
                <label>
                  Documento
                  <select
                    style={{ maxWidth: '100%', minWidth: 0 }}
                    required
                    name="target"
                    defaultValue=""
                    key={`${archived}:${query}:${offset}`}
                    disabled={!page}
                  >
                    <option value="">
                      {page ? 'Selecciona un documento' : 'Buscando…'}
                    </option>
                    {page?.items
                      .filter((item) => linkable(item, id, links))
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} · {item.originalName}
                        </option>
                      ))}
                  </select>
                </label>
                {page &&
                  !page.items.some((item) => linkable(item, id, links)) && (
                    <p role="status">
                      No hay documentos disponibles en esta página. Prueba otra
                      búsqueda o sección.
                    </p>
                  )}
                {offset > 0 && (
                  <Button
                    type="button"
                    onClick={() => {
                      setPage(undefined);
                      setOffset(offset - 30);
                    }}
                  >
                    Anterior
                  </Button>
                )}
                {page?.nextOffset != null && (
                  <Button
                    type="button"
                    onClick={() => {
                      setPage(undefined);
                      setOffset(page.nextOffset ?? offset);
                    }}
                  >
                    Siguiente
                  </Button>
                )}
              </>
            )}
            <label>
              Tipo de relación
              <select name="kind" defaultValue={editor?.kind ?? 'related'}>
                {Object.entries(relationLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Nota opcional
              <textarea
                name="note"
                maxLength={1000}
                defaultValue={editor?.note ?? ''}
              />
            </label>
            {error && <Feedback error>{error}</Feedback>}
            <Button disabled={busy || (!editor && !page)}>
              Guardar relación
            </Button>
          </form>
        </Dialog>
      )}
    </section>
  );
}

import {
  type DocumentPage,
  type DocumentRelation,
  relationLabels,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { FieldHelp } from '@photos/ui/FieldHelp';
import { useFormErrors } from '@photos/ui/useFormErrors';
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
  const [failed, setFailed] = useState(false);
  const formErrors = useFormErrors();
  useEffect(() => {
    const controller = new AbortController();
    if (revision > 0) setError('');
    setFailed(false);
    void api
      .documents<DocumentRelation[]>(path, {}, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setLinks(result);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setLinks([]);
          setFailed(true);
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
    formErrors.clear();
    search('');
    setArchived(false);
    setPage(undefined);
    setOffset(0);
    setEditor(row);
  }
  async function save(payload: unknown, form?: HTMLFormElement) {
    if (busy) return;
    setBusy(true);
    setError('');
    formErrors.clear();
    try {
      await api.documents(path, json('POST', payload));
      open(undefined);
      reload((value) => value + 1);
    } catch (reason) {
      setError(formErrors.show(form ?? null, reason) ?? message(reason));
    } finally {
      setBusy(false);
    }
  }
  const candidates =
    page?.items.filter((item) => linkable(item, id, links)) ?? [];
  return (
    <section className="document-relations">
      <div className="document-relations-title">
        <h3>Documentos relacionados</h3>
        <FieldHelp
          label="Documentos relacionados"
          text="Vincula documentos independientes de tu biblioteca sin duplicar sus archivos; el vínculo se ve desde ambos. Para un justificante o una página que forma parte de este documento, usa «Añadir anexo»."
          inline
        />
      </div>
      {failed && editor === undefined && (
        <div className="documents-block-error" role="alert">
          <p>
            No pudimos cargar los documentos relacionados: {error} Los vínculos
            no se han modificado.
          </p>
          <Button variant="subtle" onClick={() => reload((value) => value + 1)}>
            Reintentar
          </Button>
        </div>
      )}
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
      {canEdit && !failed && (
        <Button variant="secondary" disabled={busy} onClick={() => open(null)}>
          Relacionar documento
        </Button>
      )}
      {error && !failed && editor === undefined && (
        <Feedback error>{error}</Feedback>
      )}
      {editor !== undefined && (
        <Dialog
          title={editor ? 'Editar relación' : 'Relacionar documento'}
          onClose={() => {
            if (!busy) open(undefined);
          }}
        >
          <form
            className="documents-relation-form"
            onSubmit={(event) => {
              event.preventDefault();
              const element = event.currentTarget;
              const form = new FormData(element);
              void save(
                {
                  action: editor ? 'edit' : 'add',
                  target: editor?.id ?? form.get('target'),
                  kind: form.get('kind'),
                  note: form.get('note'),
                },
                element,
              );
            }}
          >
            {!editor && (
              <div className="documents-relation-help">
                <p>
                  <strong>Relacionar documento</strong> vincula dos documentos
                  independientes, como un contrato y su renovación. Cada uno
                  conserva su carpeta, sus fechas y sus permisos, y el vínculo
                  se ve desde los dos.
                </p>
                <p>
                  Si el archivo forma parte de este documento, como un
                  justificante o una página extra, usa{' '}
                  <strong>Añadir anexo</strong>.
                </p>
              </div>
            )}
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
                <fieldset
                  className="documents-choice-group documents-relation-results"
                  key={`${archived}:${query}:${offset}`}
                  aria-busy={!page}
                >
                  <legend>Documento que quieres relacionar</legend>
                  {!page ? (
                    <p role="status">Buscando…</p>
                  ) : candidates.length === 0 ? (
                    <p role="status">
                      No hay documentos disponibles en esta página. Prueba otra
                      búsqueda o sección.
                    </p>
                  ) : (
                    candidates.map((item) => (
                      <label key={item.id} className="documents-choice-card">
                        <input
                          type="radio"
                          name="target"
                          value={item.id}
                          required
                        />
                        <span>
                          <strong>{item.name}</strong>
                          <small>{item.originalName}</small>
                        </span>
                      </label>
                    ))
                  )}
                </fieldset>
                {(offset > 0 || page?.nextOffset != null) && (
                  <div className="documents-relation-pager">
                    {offset > 0 && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          setPage(undefined);
                          setOffset(Math.max(0, offset - 30));
                        }}
                      >
                        Anterior
                      </Button>
                    )}
                    {page?.nextOffset != null && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          setPage(undefined);
                          setOffset(page.nextOffset ?? offset);
                        }}
                      >
                        Siguiente
                      </Button>
                    )}
                  </div>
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
              Nota (opcional)
              <textarea
                name="note"
                maxLength={1000}
                defaultValue={editor?.note ?? ''}
              />
            </label>
            {formErrors.summary}
            {error && <Feedback error>{error}</Feedback>}
            <footer className="documents-wizard-actions">
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => open(undefined)}
              >
                Cancelar
              </Button>
              <Button disabled={busy || (!editor && !candidates.length)}>
                Guardar relación
              </Button>
            </footer>
          </form>
        </Dialog>
      )}
    </section>
  );
}

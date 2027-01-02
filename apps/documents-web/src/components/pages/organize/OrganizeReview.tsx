import { ApiError } from '@photos/api-client';
import type { DocumentFolder, DocumentItem } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { showFieldErrors } from '@photos/ui/formFeedback';
import { Icon } from '@photos/ui/Icon';
import { InputField } from '@photos/ui/InputField';
import { StatusBadge } from '@photos/ui/StatusBadge';
import { type FormEvent, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, json, message } from '../../../api';
import { format, organizationLabels } from '../../../documentLabels';
import { RelatedDocuments } from '../../../RelatedDocuments';
import { DocumentImage } from '../../views/DocumentImage';
import { DuplicateSuggestions } from './DuplicateSuggestions';

type Decision = 'organized' | 'skipped';

/** Only the fields the person actually changed are sent, so unchanged data is never rewritten. */
function changes(form: FormData, item: DocumentItem) {
  const tags = String(form.get('tags') ?? '')
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  const folderId = String(form.get('folderId') ?? '');
  return {
    ...(form.get('name') !== item.name ? { name: form.get('name') } : {}),
    ...(form.get('description') !== item.description
      ? { description: form.get('description') }
      : {}),
    ...(form.get('documentDate') !== (item.documentDate ?? '')
      ? { documentDate: form.get('documentDate') || null }
      : {}),
    ...(form.get('expiresOn') !== (item.expiresOn ?? '')
      ? { expiresOn: form.get('expiresOn') || null }
      : {}),
    ...(tags.join(', ') !== item.tags.join(', ') ? { tags } : {}),
    ...(folderId && folderId !== item.folderId ? { folderId } : {}),
  };
}

export function OrganizeReview({
  items,
  index,
  folders,
  setIndex,
  updated,
  foldersChanged,
  close,
}: {
  items: DocumentItem[];
  index: number;
  folders: DocumentFolder[];
  setIndex(index: number): void;
  updated(item: DocumentItem): void;
  foldersChanged(): Promise<void>;
  close(): void;
}) {
  const item = items[index];
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [newFolder, setNewFolder] = useState(false);
  const [folderId, setFolderId] = useState(item?.folderId ?? '');
  const [list, showList] = useState(false);
  if (!item) return null;
  // Function declarations below do not inherit the narrowing of `item`.
  const selected: DocumentItem = item;
  const writable = folders.filter((folder) => folder.canOrganize);
  const folderName = (id: string) =>
    folders.find((folder) => folder.id === id)?.name ?? 'Carpeta';
  function go(next: number) {
    setError('');
    setFieldErrors({});
    setNewFolder(false);
    const target = items[next];
    if (target) setFolderId(target.folderId);
    setIndex(next);
  }
  async function decide(
    decision: Decision,
    event?: FormEvent<HTMLFormElement>,
  ) {
    event?.preventDefault();
    const current = form.current;
    if (busy || !current) return;
    setBusy(true);
    setError('');
    setFieldErrors({});
    const data = new FormData(current);
    const edits = decision === 'organized' ? changes(data, selected) : {};
    try {
      // One request: moving, editing and marking as organized succeed or fail together.
      await api.documents(
        `/${selected.id}`,
        json('PATCH', { ...edits, organization: decision }),
      );
      const fresh = await api.documents<DocumentItem>(`/${selected.id}`);
      updated(fresh);
      go(index + 1);
    } catch (failure) {
      if (failure instanceof ApiError && failure.issues?.length)
        setFieldErrors(showFieldErrors(current, failure.issues));
      else setError(message(failure));
    } finally {
      setBusy(false);
    }
  }
  async function createFolder(name: string) {
    if (busy || !name.trim()) return;
    setBusy(true);
    setError('');
    try {
      const parent = folderId || selected.folderId;
      const { id } = await api.documents<{ id: string }>(
        '/folders',
        json('POST', { name: name.trim(), parentId: parent }),
      );
      await foldersChanged();
      setFolderId(id);
      setNewFolder(false);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }
  const preview = item.pageCount && item.state === 'published' && !item.trashed;
  return (
    <section className="documents-review" aria-label="Revisión de documentos">
      <h1 className="visually-hidden">Revisión de documentos</h1>
      <header className="documents-review-bar">
        <Button type="button" variant="secondary" onClick={close}>
          <Icon name="back" />
          Salir
        </Button>
        <strong>
          {index + 1} de {items.length}
        </strong>
        <Button
          type="button"
          variant="subtle"
          aria-expanded={list}
          onClick={() => showList(!list)}
        >
          <Icon name="list" />
          Lista
        </Button>
      </header>
      <div className="documents-review-grid">
        <nav
          className="documents-review-list"
          data-open={list}
          aria-label="Documentos por revisar"
        >
          <ol>
            {items.map((entry, position) => (
              <li key={entry.id}>
                <button
                  type="button"
                  aria-current={position === index ? 'step' : undefined}
                  onClick={() => {
                    showList(false);
                    go(position);
                  }}
                >
                  <span>{entry.name}</span>
                  {entry.organization && (
                    <small>{organizationLabels[entry.organization]}</small>
                  )}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <div className="documents-review-preview">
          {preview ? (
            <DocumentImage
              id={item.id}
              asset="pages/1"
              alt={`Primera página de ${item.name}`}
            />
          ) : (
            <span className="documents-review-placeholder">
              <Icon name="document" />
              {format(item)}
            </span>
          )}
          <Link to={`/view/${item.id}`} target="_blank" rel="noopener">
            Abrir en el visor
          </Link>
        </div>
        <form
          key={item.id}
          ref={form}
          className="documents-form documents-review-form"
          onSubmit={(event) => void decide('organized', event)}
        >
          <div className="documents-review-status">
            {item.organization && (
              <StatusBadge
                tone={item.organization === 'organized' ? 'success' : 'warning'}
              >
                {organizationLabels[item.organization]}
              </StatusBadge>
            )}
            {item.sourcePath && <small>Procedencia: {item.sourcePath}</small>}
          </div>
          <InputField
            name="name"
            label="Nombre"
            required
            maxLength={255}
            defaultValue={item.name}
            error={fieldErrors.name}
          />
          <label>
            Carpeta de destino{' '}
            <select
              name="folderId"
              value={folderId}
              onChange={(event) => setFolderId(event.currentTarget.value)}
            >
              {!writable.some((folder) => folder.id === item.folderId) && (
                <option value={item.folderId}>
                  {folderName(item.folderId)}
                </option>
              )}
              {writable.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.name}
                </option>
              ))}
            </select>
          </label>
          {newFolder ? (
            <div className="documents-inline-create">
              <input
                aria-label="Nombre de la nueva carpeta"
                placeholder="Por ejemplo, Seguros 2025"
                maxLength={120}
                // biome-ignore lint/a11y/noAutofocus: Opened on demand by the person.
                autoFocus
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void createFolder(event.currentTarget.value);
                  }
                  if (event.key === 'Escape') setNewFolder(false);
                }}
              />
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={(event) =>
                  void createFolder(
                    (
                      event.currentTarget
                        .previousElementSibling as HTMLInputElement | null
                    )?.value ?? '',
                  )
                }
              >
                Crear
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="subtle"
              onClick={() => setNewFolder(true)}
            >
              <Icon name="plus" />
              Nueva carpeta dentro de {folderName(folderId || item.folderId)}
            </Button>
          )}
          <InputField
            name="documentDate"
            type="date"
            label="Fecha del documento (opcional)"
            defaultValue={item.documentDate ?? ''}
            error={fieldErrors.documentDate}
          />
          <InputField
            name="expiresOn"
            type="date"
            label="Fecha de vencimiento (opcional)"
            hint="Pasaportes, seguros, permisos o certificados."
            defaultValue={item.expiresOn ?? ''}
            error={fieldErrors.expiresOn}
          />
          <InputField
            name="tags"
            label="Etiquetas (opcional)"
            placeholder="Por ejemplo: seguro, coche, 2025"
            hint="Sepáralas con comas."
            defaultValue={item.tags.join(', ')}
            error={fieldErrors.tags}
          />
          <label>
            Descripción (opcional)
            <textarea
              name="description"
              maxLength={2048}
              rows={3}
              defaultValue={item.description}
            />
          </label>
          {error && <Feedback error>{error}</Feedback>}
          <div className="documents-review-actions">
            <Button disabled={busy}>
              <Icon name="check" />
              Guardar y siguiente
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void decide('skipped')}
            >
              Omitir
            </Button>
            <Button
              type="button"
              variant="subtle"
              disabled={busy || index === 0}
              onClick={() => go(index - 1)}
            >
              <Icon name="previous" />
              Anterior
            </Button>
          </div>
        </form>
        <aside className="documents-review-extra">
          <DuplicateSuggestions id={item.id} />
          <RelatedDocuments id={item.id} canEdit={item.canOrganize} />
        </aside>
      </div>
    </section>
  );
}

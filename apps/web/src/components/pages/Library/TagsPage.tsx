import { ApiError } from '@photos/api-client';
import {
  type MediaTag,
  mediaTagInputSchema,
  type TagRemovalPreview,
} from '@photos/shared';
import { EmptyState } from '@photos/ui/EmptyState';
import { useFormErrors } from '@photos/ui/useFormErrors';
import { type FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, canManageLibrary, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import { Icon } from '../../core/Icon';
import { InputField } from '../../core/InputField';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
import styles from './LibraryPage.module.css';
import tagStyles from './TagsPage.module.css';

type Action =
  | { type: 'create' }
  | { type: 'rename'; tag: MediaTag }
  | { type: 'delete'; tag: MediaTag };

export function TagsPage() {
  const [query, setQuery] = useState('');
  const [revision, setRevision] = useState(0);
  const [offset, setOffset] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [tags, setTags] = useState<MediaTag[]>([]);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [action, setAction] = useState<Action>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision reloads the first page after saving.
  useEffect(() => {
    const request = new AbortController();
    setPending(true);
    setError('');
    void api.listTags(query, offset, request.signal).then(
      (page) => {
        if (request.signal.aborted) return;
        setTags((previous) =>
          Array.from(
            new Map(
              [...(offset ? previous : []), ...page.items].map((tag) => [
                tag.id,
                tag,
              ]),
            ).values(),
          ),
        );
        setNextOffset(page.nextOffset);
        setPending(false);
      },
      (failure) => {
        if (request.signal.aborted) return;
        setError(errorMessage(failure));
        setPending(false);
      },
    );
    return () => request.abort();
  }, [query, offset, revision]);

  function reload() {
    setOffset(0);
    setRevision((value) => value + 1);
  }

  return (
    <div className={tagStyles.page}>
      <PageHeading
        title="Etiquetas"
        actions={<HelpLink article="metadata" topic="etiquetas y metadatos" />}
        description="Agrupa fotos y vídeos con temas que puedas volver a buscar."
      />
      <Panel>
        <div className={tagStyles.toolbar}>
          <InputField
            label="Buscar etiquetas"
            name="tagSearch"
            type="search"
            value={query}
            maxLength={80}
            onChange={(event) => {
              setTags([]);
              setOffset(0);
              setQuery(event.target.value);
            }}
          />
          {canManageLibrary() && (
            <Button onClick={() => setAction({ type: 'create' })}>
              Crear etiqueta
            </Button>
          )}
        </div>
        {notice && <Feedback>{notice}</Feedback>}
        {error && (
          <Feedback error>
            {error}{' '}
            <Button variant="secondary" onClick={reload}>
              Reintentar
            </Button>
          </Feedback>
        )}
        {pending && <p role="status">Cargando etiquetas…</p>}
        {!pending && !error && !tags.length && (
          <EmptyState title="No se encontraron etiquetas." />
        )}
        {tags.length > 0 && (
          <ul className={tagStyles.list}>
            {tags.map((tag) => (
              <li key={tag.id} className={tagStyles.row}>
                <Link to={`/library?tag=${tag.id}`} className={tagStyles.tag}>
                  <Icon name="tag" />
                  <span>
                    <strong>{tag.name}</strong>
                    <small>
                      {tag.count.toLocaleString('es')}{' '}
                      {tag.count === 1 ? 'archivo' : 'archivos'}
                    </small>
                  </span>
                </Link>
                {canManageLibrary() && (
                  <div className={styles.actions}>
                    <Button
                      variant="secondary"
                      onClick={() => setAction({ type: 'rename', tag })}
                    >
                      Renombrar
                    </Button>
                    <Button
                      variant="subtle"
                      onClick={() => setAction({ type: 'delete', tag })}
                    >
                      Eliminar
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {nextOffset !== null && (
          <Button
            disabled={pending}
            variant="secondary"
            onClick={() => setOffset(nextOffset)}
          >
            Ver más
          </Button>
        )}
      </Panel>
      {action?.type === 'delete' && (
        <TagRemovalDialog
          id={action.tag.id}
          onClose={() => setAction(undefined)}
          onRemoved={() => {
            setAction(undefined);
            setNotice('Etiqueta eliminada.');
            reload();
          }}
        />
      )}
      {action && action.type !== 'delete' && (
        <TagDialog
          action={action}
          onClose={() => setAction(undefined)}
          onSaved={(message) => {
            setAction(undefined);
            setNotice(message);
            reload();
          }}
        />
      )}
    </div>
  );
}

function TagDialog({
  action,
  onClose,
  onSaved,
}: {
  action: { type: 'create' } | { type: 'rename'; tag: MediaTag };
  onClose(): void;
  onSaved(message: string): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [nameError, setNameError] = useState('');
  const title =
    action.type === 'create' ? 'Crear etiqueta' : 'Renombrar etiqueta';
  const formErrors = useFormErrors();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError('');
    setNameError('');
    formErrors.clear();
    try {
      const name = mediaTagInputSchema.safeParse({ name: data.get('name') });
      if (!name.success) {
        setNameError('Escribe un nombre de entre 1 y 80 caracteres.');
        return;
      }
      await api.saveTag(
        name.data.name,
        action.type === 'rename' ? action.tag.id : undefined,
      );
      onSaved('Etiqueta guardada.');
    } catch (failure) {
      setError(formErrors.show(form, failure) ?? errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} onClose={() => !busy && onClose()}>
      <form onSubmit={(event) => void submit(event)}>
        <InputField
          label="Nombre"
          name="name"
          required
          maxLength={80}
          defaultValue={action.type === 'rename' ? action.tag.name : ''}
          error={nameError}
        />
        {error && <Feedback error>{error}</Feedback>}
        <div className={styles.actions}>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={onClose}
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={busy}>
            Guardar etiqueta
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function TagRemovalDialog({
  id,
  onClose,
  onRemoved,
}: {
  id: string;
  onClose(): void;
  onRemoved(): void;
}) {
  const [preview, setPreview] = useState<TagRemovalPreview>();
  const [pending, setPending] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt refreshes the confirmation.
  useEffect(() => {
    const request = new AbortController();
    void api.previewTagRemoval(id, request.signal).then(
      (data) => {
        if (request.signal.aborted) return;
        setPreview(data);
        setPending(false);
      },
      (failure) => {
        if (request.signal.aborted) return;
        setError(errorMessage(failure));
        setPending(false);
      },
    );
    return () => request.abort();
  }, [id, attempt]);

  function refresh() {
    setPreview(undefined);
    setPending(true);
    setAttempt((value) => value + 1);
  }

  async function remove() {
    if (!preview || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.removeTag(id, preview.confirmation);
      onRemoved();
    } catch (failure) {
      setError(errorMessage(failure));
      if (failure instanceof ApiError && failure.code === 'TAG_REMOVAL_CHANGED')
        refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Eliminar etiqueta" onClose={() => !busy && onClose()}>
      {pending && <p role="status">Consultando los archivos asociados…</p>}
      {preview && (
        <p role="status">
          «{preview.name}» se quitará de {preview.count}{' '}
          {preview.count === 1 ? 'archivo asociado' : 'archivos asociados'} en
          total, incluidos Archivo y Papelera.
        </p>
      )}
      {error && <Feedback error>{error}</Feedback>}
      <div className={styles.actions}>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={onClose}
        >
          Cancelar
        </Button>
        {!pending && !preview && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setError('');
              refresh();
            }}
          >
            Reintentar consulta
          </Button>
        )}
        <Button
          type="button"
          variant="danger"
          disabled={!preview || busy}
          onClick={() => void remove()}
        >
          {busy ? 'Eliminando…' : 'Confirmar eliminación'}
        </Button>
      </div>
    </Dialog>
  );
}

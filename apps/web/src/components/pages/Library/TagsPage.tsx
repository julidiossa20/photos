import { type MediaTag, mediaTagInputSchema } from '@photos/shared';
import { type FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import styles from './LibraryPage.module.css';

type Action = { type: 'create' } | { type: 'rename' | 'delete'; tag: MediaTag };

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
    <>
      <PageHeading
        title="Etiquetas"
        description="Agrupa fotos y vídeos con temas que puedas volver a buscar."
      />
      <Panel>
        <div className={styles.actions}>
          <label>
            Buscar etiquetas
            <input
              value={query}
              maxLength={80}
              onChange={(event) => {
                setTags([]);
                setOffset(0);
                setQuery(event.target.value);
              }}
            />
          </label>
          <Button onClick={() => setAction({ type: 'create' })}>
            Crear etiqueta
          </Button>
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
          <p>No se encontraron etiquetas.</p>
        )}
        {tags.length > 0 && (
          <ul>
            {tags.map((tag) => (
              <li key={tag.id}>
                <div className={styles.actions}>
                  <Link to={`/library?tag=${tag.id}`}>{tag.name}</Link>
                  <span>{tag.count} archivos</span>
                  <Button
                    variant="subtle"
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
      {action && (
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
    </>
  );
}

function TagDialog({
  action,
  onClose,
  onSaved,
}: {
  action: Action;
  onClose(): void;
  onSaved(message: string): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const title =
    action.type === 'create'
      ? 'Crear etiqueta'
      : action.type === 'rename'
        ? 'Renombrar etiqueta'
        : 'Eliminar etiqueta';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      if (action.type === 'delete') {
        await api.removeTag(action.tag.id);
        onSaved('Etiqueta eliminada.');
        return;
      }
      const name = mediaTagInputSchema.safeParse({ name: data.get('name') });
      if (!name.success) {
        setError('Escribe un nombre válido de hasta 80 caracteres.');
        return;
      }
      await api.saveTag(
        name.data.name,
        action.type === 'rename' ? action.tag.id : undefined,
      );
      onSaved('Etiqueta guardada.');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} onClose={() => !busy && onClose()}>
      <form onSubmit={(event) => void submit(event)}>
        {action.type === 'delete' ? (
          <p>
            «{action.tag.name}» aparece en {action.tag.count} archivos de la
            galería. Al eliminarla se quitará de todos sus archivos, incluso los
            que estén en Archivo o Papelera.
          </p>
        ) : (
          <label>
            Nombre
            <input
              name="name"
              required
              maxLength={80}
              defaultValue={action.type === 'rename' ? action.tag.name : ''}
            />
          </label>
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
          <Button
            type="submit"
            variant={action.type === 'delete' ? 'danger' : undefined}
            disabled={busy}
          >
            {action.type === 'delete'
              ? 'Eliminar etiqueta'
              : 'Guardar etiqueta'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

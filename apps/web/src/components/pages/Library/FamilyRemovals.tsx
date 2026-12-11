import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './LibraryUpload.module.css';

type Removal = Awaited<ReturnType<typeof api.familyRemovals>>[number];

export function FamilyRemovals({
  onReviewed,
}: {
  onReviewed(): Promise<void>;
}) {
  const [items, setItems] = useState<Removal[]>();
  const [selected, setSelected] = useState<Removal>();
  const [error, setError] = useState('');
  useEffect(() => {
    const active = new AbortController();
    void api.familyRemovals(active.signal).then(
      (value) => {
        if (!active.signal.aborted) setItems(value);
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, []);
  return (
    <Panel>
      <h3>Eliminaciones pendientes</h3>
      {error && <Feedback error>{error}</Feedback>}
      {!items && !error && <Feedback>Buscando solicitudes…</Feedback>}
      {items?.length === 0 && <p>No hay eliminaciones pendientes.</p>}
      <ul className={styles.history}>
        {items?.map((item) => (
          <li key={item.id}>
            <strong>{item.title}</strong>
            <span>{item.requester ?? 'Cuenta familiar'}</span>
            <Button variant="secondary" onClick={() => setSelected(item)}>
              Revisar solicitud
            </Button>
          </li>
        ))}
      </ul>
      {selected && (
        <RemovalDecision
          item={selected}
          onClose={() => setSelected(undefined)}
          onSaved={async () => {
            setItems(await api.familyRemovals());
            setSelected(undefined);
            await onReviewed();
          }}
        />
      )}
    </Panel>
  );
}

function RemovalDecision({
  item,
  onClose,
  onSaved,
}: {
  item: Removal;
  onClose(): void;
  onSaved(): Promise<void>;
}) {
  const [refs, setRefs] =
    useState<Awaited<ReturnType<typeof api.removalReferences>>>();
  const [tree, setTree] =
    useState<Awaited<ReturnType<typeof api.familyTree>>>();
  const [action, setAction] = useState<'reject' | 'resolve' | 'trash'>(
    'resolve',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const active = new AbortController();
    void Promise.all([
      api.removalReferences(item.id, active.signal),
      api.familyTree(active.signal),
    ]).then(
      ([references, structure]) => {
        if (!active.signal.aborted) {
          setRefs(references);
          setTree(structure);
        }
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, [item.id]);
  function path(folder: string | null): string {
    const parts: string[] = [];
    let cursor = folder;
    while (cursor && parts.length < 13) {
      const match = tree?.folders.find(({ id }) => id === cursor);
      if (!match) break;
      parts.unshift(match.name);
      cursor = match.parentId;
    }
    return parts.join(' / ');
  }
  async function save(fields: FormData) {
    setBusy(true);
    setError('');
    try {
      await api.resolveRemoval(item.id, {
        action,
        folders:
          action === 'trash'
            ? refs?.folders.map(({ id }) => id)
            : fields.getAll('folder').map(String),
        albums:
          action === 'trash'
            ? refs?.albums.map(({ id }) => id)
            : fields.getAll('album').map(String),
        rehome: fields.getAll('rehome').map(String),
        keepHidden: fields.has('hidden'),
      });
      await onSaved();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Resolver solicitud de eliminación"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <p>
        {item.title} · {item.requester ?? 'Cuenta familiar'}
      </p>
      {error && <Feedback error>{error}</Feedback>}
      {!refs && !error && <Feedback>Cargando referencias…</Feedback>}
      {refs && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save(new FormData(event.currentTarget));
          }}
        >
          <label>
            Decisión{' '}
            <select
              value={action}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setAction(
                  value === 'trash' || value === 'reject' ? value : 'resolve',
                );
              }}
            >
              <option value="resolve">
                Conservar o retirar referencias elegidas
              </option>
              <option value="reject">Rechazar y devolver la visibilidad</option>
              <option value="trash">Retirar todo y mover a Papelera</option>
            </select>
          </label>
          <fieldset disabled={busy || action !== 'resolve'}>
            <legend>
              Referencias actuales. Marca las que quieres retirar.
            </legend>
            {refs.folders.map(({ id, name, folderId }) => (
              <div key={id}>
                <label>
                  <input
                    name="folder"
                    type="checkbox"
                    value={id}
                    defaultChecked={false}
                  />{' '}
                  {[path(folderId), name].filter(Boolean).join(' / ')}
                </label>
              </div>
            ))}
            {refs.albums.map(({ id, name, folderId }) => (
              <div key={id}>
                <label>
                  <input
                    name="album"
                    type="checkbox"
                    value={id}
                    defaultChecked={false}
                  />{' '}
                  {[path(folderId), name].filter(Boolean).join(' / ')} (álbum)
                </label>
              </div>
            ))}
            {!refs.folders.length && !refs.albums.length && (
              <p>No quedan referencias.</p>
            )}
          </fieldset>
          {action === 'resolve' && (
            <fieldset disabled={busy}>
              <legend>Reubicar (opcional)</legend>
              <p>
                Publicar en otro destino puede ampliar quién ve la fotografía.
              </p>
              {tree?.folders
                .filter(({ parentId }) => parentId === null)
                .map(({ id, name }) => (
                  <div key={id}>
                    <label>
                      <input type="checkbox" name="rehome" value={id} /> {name}
                    </label>
                  </div>
                ))}
            </fieldset>
          )}
          {action === 'trash' && (
            <p>
              Esta decisión retira todas las referencias y mueve la fotografía a
              Papelera.
            </p>
          )}
          {action !== 'reject' && (
            <div>
              <label>
                <input type="checkbox" name="hidden" defaultChecked />{' '}
                Mantenerla oculta para quien la solicitó
              </label>
            </div>
          )}
          <Button type="submit" disabled={busy}>
            Confirmar decisión
          </Button>
        </form>
      )}
    </Dialog>
  );
}

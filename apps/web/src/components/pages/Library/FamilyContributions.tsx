import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './LibraryUpload.module.css';

type Page = Awaited<ReturnType<typeof api.familyContributions>>;
type Option = { id: string; name: string };
export function FamilyContributions({
  folders,
  albums,
  onReviewed,
}: {
  folders: Option[];
  albums: Option[];
  onReviewed(): Promise<void>;
}) {
  const [page, setPage] = useState<Page>();
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const active = new AbortController();
    void api.familyContributions(undefined, active.signal).then(
      (value) => {
        if (!active.signal.aborted) setPage(value);
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, []);
  async function review(action: 'approve' | 'reject', fields?: FormData) {
    setBusy(true);
    setError('');
    try {
      await api.resolveContributions({
        ids: selected,
        action,
        folders: fields?.getAll('folder').map(String),
        albums: fields?.getAll('album').map(String),
      });
      setSelected([]);
      setPage(await api.familyContributions());
      await onReviewed();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel>
      <h3>Aportaciones pendientes</h3>
      {error && <Feedback error>{error}</Feedback>}
      {!page && !error && <Feedback>Buscando aportaciones…</Feedback>}
      {page?.items.length === 0 && <p>No hay aportaciones por revisar.</p>}
      <ul className={styles.history}>
        {page?.items.map((item) => (
          <li key={item.id}>
            <label>
              <input
                type="checkbox"
                checked={selected.includes(item.id)}
                disabled={busy}
                onChange={(event) => {
                  setSelected(
                    event.currentTarget.checked
                      ? [...selected, item.id]
                      : selected.filter((id) => id !== item.id),
                  );
                }}
              />{' '}
              {item.title ?? 'Archivo aportado'}
            </label>
            <span>{item.author ?? 'Cuenta familiar'}</span>
            {item.ready ? (
              <a
                href={api.contributionPreview(item.id, item.kind === 'video')}
                target="_blank"
                rel="noreferrer"
              >
                Abrir vista previa
              </a>
            ) : (
              <span>
                {item.processingStatus === 'failed'
                  ? 'Falló el procesamiento'
                  : 'Vista previa en preparación'}
              </span>
            )}
            {item.suggestedFolders.length > 0 && (
              <span>
                Destinos sugeridos:{' '}
                {folders
                  .filter(({ id }) => item.suggestedFolders.includes(id))
                  .map(({ name }) => name)
                  .join(', ') || 'Carpetas que ya no están disponibles'}
              </span>
            )}
          </li>
        ))}
      </ul>
      {selected.length > 0 && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void review('approve', new FormData(event.currentTarget));
          }}
        >
          <p>
            {selected.length} aportaciones seleccionadas. Publicar en una
            carpeta o álbum puede ampliar quién ve el contenido.
          </p>
          <fieldset disabled={busy}>
            <legend>Carpetas principales de destino</legend>
            {folders.map(({ id, name }) => (
              <div key={id}>
                <label>
                  <input type="checkbox" name="folder" value={id} /> {name}
                </label>
              </div>
            ))}
            {!folders.length && (
              <p>Crea una carpeta principal para publicar.</p>
            )}
          </fieldset>
          {!!albums.length && (
            <details>
              <summary>También añadir a álbumes</summary>
              {albums.map(({ id, name }) => (
                <div key={id}>
                  <label>
                    <input type="checkbox" name="album" value={id} /> {name}
                  </label>
                </div>
              ))}
            </details>
          )}
          <p>
            Si dejas los destinos vacíos, quedarán disponibles para organizar en
            Administración.
          </p>
          <Button type="submit" disabled={busy}>
            Aprobar selección
          </Button>{' '}
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => void review('reject')}
          >
            Rechazar selección
          </Button>
        </form>
      )}
      {page?.next && (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setSelected([]);
            void api
              .familyContributions(page.next ?? undefined)
              .then(setPage, (failure) => setError(errorMessage(failure)));
          }}
        >
          Más aportaciones
        </Button>
      )}
    </Panel>
  );
}

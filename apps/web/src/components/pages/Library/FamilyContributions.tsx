import { EmptyState } from '@photos/ui/EmptyState';
import { useFormErrors } from '@photos/ui/useFormErrors';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import { DestinationAudience } from './DestinationAudience';
import { FamilyPreview } from './FamilyPreview';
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
  const [filters, setFilters] = useState<{
    person?: string;
    from?: string;
    processing?: string;
  }>({});
  const [cursor, setCursor] = useState<string>();
  const [previous, setPrevious] = useState<(string | undefined)[]>([]);
  const [audience, setAudience] = useState({
    folders: [] as string[],
    albums: [] as string[],
  });
  const [page, setPage] = useState<Page>();
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const formErrors = useFormErrors();
  const processing = page?.items.some(
    (item) => !item.ready && item.processingStatus !== 'failed',
  );
  useEffect(() => {
    const active = new AbortController();
    void api.familyContributions(cursor, active.signal, filters).then(
      (value) => {
        if (!active.signal.aborted) setPage(value);
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, [cursor, filters]);
  useEffect(() => {
    if (!processing || busy) return;
    const active = new AbortController();
    const timer = window.setInterval(() => {
      void api.familyContributions(cursor, active.signal, filters).then(
        (value) => {
          if (!active.signal.aborted) setPage(value);
        },
        (failure) => {
          if (!active.signal.aborted) setError(errorMessage(failure));
        },
      );
    }, 5000);
    return () => {
      window.clearInterval(timer);
      active.abort();
    };
  }, [busy, cursor, filters, processing]);
  async function review(action: 'approve' | 'reject', form?: HTMLFormElement) {
    const fields = form && new FormData(form);
    setBusy(true);
    setError('');
    formErrors.clear();
    try {
      await api.resolveContributions({
        ids: selected,
        action,
        folders: fields?.getAll('folder').map(String),
        albums: fields?.getAll('album').map(String),
      });
      setSelected([]);
      setAudience({ folders: [], albums: [] });
      setPrevious([]);
      setCursor(undefined);
      setPage(await api.familyContributions(undefined, undefined, filters));
      await onReviewed();
    } catch (failure) {
      setError(formErrors.show(form ?? null, failure) ?? errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel>
      <h3>Aportaciones pendientes</h3>
      {error && <Feedback error>{error}</Feedback>}
      {!page && !error && <Feedback>Buscando aportaciones…</Feedback>}
      {page?.items.length === 0 && (
        <EmptyState title="No hay aportaciones por revisar." />
      )}
      <form
        className={styles.moderationFilters}
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          setError('');
          setPage(undefined);
          setSelected([]);
          setPrevious([]);
          setCursor(undefined);
          setFilters({
            person: String(fields.get('person') ?? ''),
            from: String(fields.get('from') ?? ''),
            processing: String(fields.get('processing') ?? ''),
          });
        }}
      >
        <label>
          Persona
          <input type="search" name="person" maxLength={80} />
        </label>
        <label>
          Desde el día
          <input type="date" name="from" />
        </label>
        <label>
          Procesamiento
          <select name="processing">
            <option value="">Todos</option>
            <option value="ready">Lista</option>
            <option value="pending">Pendiente</option>
            <option value="running">En proceso</option>
            <option value="failed">Con errores</option>
          </select>
        </label>
        <Button type="submit" variant="secondary">
          Filtrar
        </Button>
      </form>
      {!!page?.items.length && (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => setSelected(page.items.map(({ id }) => id))}
          >
            Seleccionar esta página
          </Button>
          {!!selected.length && (
            <Button
              variant="subtle"
              disabled={busy}
              onClick={() => {
                setSelected([]);
                setAudience({ folders: [], albums: [] });
              }}
            >
              Limpiar selección
            </Button>
          )}
        </div>
      )}
      <ul className={styles.photoCards}>
        {page?.items.map((item) => (
          <li key={item.id}>
            {item.ready && (
              <FamilyPreview
                title={item.title ?? 'Archivo aportado'}
                kind={item.kind}
                thumbnail={api.contributionPreview(item.id, false, true)}
                preview={api.contributionPreview(
                  item.id,
                  item.kind === 'video',
                )}
                source={{ collection: 'contributions', id: item.id }}
              />
            )}
            <label className={styles.checkLine}>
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
            <time dateTime={item.submittedAt}>
              {new Date(item.submittedAt).toLocaleDateString('es')}
            </time>
            {!item.ready && (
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
          onChange={(event) => {
            const fields = new FormData(event.currentTarget);
            setAudience({
              folders: fields.getAll('folder').map(String),
              albums: fields.getAll('album').map(String),
            });
          }}
          onSubmit={(event) => {
            event.preventDefault();
            void review('approve', event.currentTarget);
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
                  <label className={styles.checkLine}>
                    <input type="checkbox" name="album" value={id} /> {name}
                  </label>
                </div>
              ))}
            </details>
          )}
          <DestinationAudience
            folders={audience.folders}
            albums={audience.albums}
          />
          <p>
            Si dejas los destinos vacíos, quedarán disponibles para organizar en
            Administración.
          </p>
          {formErrors.summary}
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
      <div className={styles.actions}>
        {!!previous.length && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setSelected([]);
              setPage(undefined);
              setError('');
              setCursor(previous.at(-1));
              setPrevious(previous.slice(0, -1));
            }}
          >
            Página anterior
          </Button>
        )}
        {page?.next && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setSelected([]);
              setPage(undefined);
              setError('');
              setPrevious([...previous, cursor]);
              setCursor(page.next ?? undefined);
            }}
          >
            Más aportaciones
          </Button>
        )}
      </div>
    </Panel>
  );
}

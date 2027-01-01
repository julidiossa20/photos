import type {
  DocumentFolder,
  DocumentOrganizeQueue,
  DocumentOrganizeSummary,
  DocumentPage,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { EmptyState } from '@photos/ui/EmptyState';
import { Feedback } from '@photos/ui/Feedback';
import { FieldHelp } from '@photos/ui/FieldHelp';
import { Icon } from '@photos/ui/Icon';
import { PageHeading } from '@photos/ui/PageHeading';
import { ProgressBar } from '@photos/ui/ProgressBar';
import { Skeleton } from '@photos/ui/Skeleton';
import { StatusBadge } from '@photos/ui/StatusBadge';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, message } from '../../../api';
import { organizationLabels, queueLabels } from '../../../documentLabels';
import { LibraryNavigation } from '../library/LibraryNavigation';
import { OrganizeReview } from './OrganizeReview';

const queueOrder: DocumentOrganizeQueue[] = [
  'pending',
  'unclassified',
  'duplicates',
  'undated',
  'untagged',
  'organized',
  'skipped',
];

export function OrganizePage({ admin }: { admin: boolean }) {
  const [params, setParams] = useSearchParams();
  const queue = (
    queueOrder.includes(params.get('queue') as DocumentOrganizeQueue)
      ? params.get('queue')
      : 'pending'
  ) as DocumentOrganizeQueue;
  const batch = params.get('batch') ?? '';
  const folder = params.get('folder') ?? '';
  const [summary, setSummary] = useState<DocumentOrganizeSummary>();
  const [folders, setFolders] = useState<DocumentFolder[]>([]);
  const [page, setPage] = useState<DocumentPage>();
  const [review, setReview] = useState<number>();
  const [revision, reload] = useState(0);
  const [error, setError] = useState('');
  const loadFolders = useCallback(
    () =>
      api
        .documents<DocumentFolder[]>('/folders')
        .then(setFolders, (failure) => setError(message(failure))),
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: Revision reloads the same query after a review.
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ view: 'organize', queue });
    if (batch) query.set('batch', batch);
    if (folder) query.set('folder', folder);
    setPage(undefined);
    setError('');
    void Promise.all([
      api.documents<DocumentOrganizeSummary>(
        '/organize/summary',
        {},
        controller.signal,
      ),
      api.documents<DocumentFolder[]>('/folders', {}, controller.signal),
      api.documents<DocumentPage>(`?${query}`, {}, controller.signal),
    ]).then(
      ([nextSummary, nextFolders, nextPage]) => {
        if (controller.signal.aborted) return;
        setSummary(nextSummary);
        setFolders(nextFolders);
        setPage(nextPage);
      },
      (failure) => {
        if (!controller.signal.aborted) setError(message(failure));
      },
    );
    return () => controller.abort();
  }, [queue, batch, folder, revision]);
  const autoReview = params.get('review') === '1';
  useEffect(() => {
    if (autoReview && page?.items.length) {
      setReview(0);
      const next = new URLSearchParams(params);
      next.delete('review');
      setParams(next, { replace: true });
    }
  }, [autoReview, page, params, setParams]);
  function choose(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
    setReview(undefined);
  }
  const items = page?.items ?? [];
  const reviewing = review !== undefined && review < items.length;
  const finished = review !== undefined && review >= items.length;
  const organized = summary?.counts.organized ?? 0;
  const activeBatch = summary?.batches.find((entry) => entry.id === batch);
  const activeFolder = folders.find((entry) => entry.id === folder);
  return (
    <div className="documents-layout">
      <LibraryNavigation
        folders={folders}
        ancestors={[]}
        current=""
        view="organize"
        admin={admin}
      />
      <main className="documents-main" id="documents-main">
        {reviewing ? (
          <OrganizeReview
            items={items}
            index={review}
            folders={folders}
            setIndex={setReview}
            updated={(fresh) =>
              setPage(
                (current) =>
                  current && {
                    ...current,
                    items: current.items.map((entry) =>
                      entry.id === fresh.id ? fresh : entry,
                    ),
                  },
              )
            }
            foldersChanged={loadFolders}
            close={() => {
              setReview(undefined);
              reload((value) => value + 1);
            }}
          />
        ) : (
          <>
            <PageHeading
              title="Organizar"
              description="Revisa con calma los documentos de la bandeja de entrada: comprueba su nombre, elige su carpeta y añade fechas o etiquetas."
              actions={
                <Button
                  type="button"
                  disabled={!items.length}
                  onClick={() => setReview(0)}
                >
                  <Icon name="play" />
                  {queue === 'pending'
                    ? 'Continuar organizando'
                    : 'Revisar esta lista'}
                </Button>
              }
            />
            {error && <Feedback error>{error}</Feedback>}
            {finished && (
              <Feedback>
                Has revisado esta tanda.{' '}
                <Button
                  type="button"
                  variant="subtle"
                  onClick={() => {
                    setReview(undefined);
                    reload((value) => value + 1);
                  }}
                >
                  Cargar los siguientes
                </Button>
              </Feedback>
            )}
            {!summary && !error && <Skeleton lines={4} />}
            {summary && (
              <section className="documents-organize-progress">
                <div>
                  <h2>Progreso</h2>
                  <p>
                    {organized} de {summary.total} documentos organizados ·{' '}
                    {summary.counts.pending} en la bandeja de entrada
                  </p>
                </div>
                <ProgressBar
                  value={organized}
                  max={summary.total || 1}
                  label="Documentos organizados"
                />
              </section>
            )}
            {summary && (
              <section aria-labelledby="organize-filters">
                <div className="documents-section-title">
                  <h2 id="organize-filters">Qué revisar</h2>
                  <FieldHelp
                    label="filtros de organización"
                    text="Un mismo documento puede aparecer en varios filtros, por ejemplo sin fecha y sin etiquetas. Por eso los números no se suman."
                    inline
                  />
                </div>
                <div className="documents-chips">
                  {queueOrder.map((key) => (
                    <button
                      type="button"
                      key={key}
                      aria-pressed={queue === key}
                      onClick={() =>
                        choose('queue', key === 'pending' ? '' : key)
                      }
                    >
                      {queueLabels[key]}
                      <span>{summary.counts[key]}</span>
                    </button>
                  ))}
                </div>
                <div className="documents-organize-scope">
                  <label>
                    Carpeta{' '}
                    <select
                      value={folder}
                      onChange={(event) =>
                        choose('folder', event.currentTarget.value)
                      }
                    >
                      <option value="">Todas las carpetas</option>
                      {folders.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {(activeBatch || batch) && (
                    <StatusBadge tone="info">
                      Importación: {activeBatch?.label || 'seleccionada'}
                      <button
                        type="button"
                        aria-label="Quitar el filtro de importación"
                        onClick={() => choose('batch', '')}
                      >
                        <Icon name="close" />
                      </button>
                    </StatusBadge>
                  )}
                </div>
              </section>
            )}
            {summary && summary.batches.length > 0 && (
              <section aria-labelledby="organize-batches">
                <h2 id="organize-batches">Importaciones recientes</h2>
                <ul className="documents-batches">
                  {summary.batches.map((entry) => (
                    <li key={entry.id}>
                      <span>
                        <strong>{entry.label || 'Importación'}</strong>
                        <small>
                          {new Date(entry.createdAt).toLocaleDateString('es')} ·{' '}
                          {entry.pending
                            ? `${entry.pending} de ${entry.total} pendientes`
                            : `${entry.total} documentos, todo revisado`}
                        </small>
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        aria-pressed={entry.id === batch}
                        onClick={() => choose('batch', entry.id)}
                      >
                        Revisar
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section aria-labelledby="organize-list">
              <h2 id="organize-list">
                {queueLabels[queue]}
                {activeFolder && ` en ${activeFolder.name}`}
              </h2>
              {!page && !error && <Skeleton />}
              {page && !items.length && (
                <EmptyState
                  title={
                    queue === 'pending'
                      ? 'La bandeja de entrada está vacía'
                      : 'No hay documentos en este filtro'
                  }
                  description={
                    queue === 'pending'
                      ? 'Cuando subas documentos con la opción Bandeja de entrada aparecerán aquí para revisarlos.'
                      : 'Prueba con otro filtro o con otra carpeta.'
                  }
                  action={
                    <Link to="/" className="documents-text-link">
                      Volver a Documentos
                    </Link>
                  }
                />
              )}
              {items.length > 0 && (
                <ol className="documents-organize-list">
                  {items.map((item, position) => (
                    <li key={item.id}>
                      <button type="button" onClick={() => setReview(position)}>
                        <Icon name="document" />
                        <span>
                          <strong>{item.name}</strong>
                          <small>
                            {folders.find((entry) => entry.id === item.folderId)
                              ?.name ?? 'Carpeta'}{' '}
                            ·{' '}
                            {new Date(item.createdAt).toLocaleDateString('es')}
                          </small>
                        </span>
                        {item.organization && (
                          <StatusBadge
                            tone={
                              item.organization === 'organized'
                                ? 'success'
                                : 'warning'
                            }
                          >
                            {organizationLabels[item.organization]}
                          </StatusBadge>
                        )}
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              {page?.nextOffset !== null && page && (
                <p>
                  Se muestran los primeros {items.length}. Al terminar esta
                  tanda podrás cargar los siguientes.
                </p>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

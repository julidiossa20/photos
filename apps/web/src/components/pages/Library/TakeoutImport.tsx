import type {
  MediaTag,
  TakeoutInbox,
  TakeoutJob,
  TakeoutPreview,
} from '@photos/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './LibraryUpload.module.css';
import { TakeoutFolderPicker } from './TakeoutFolderPicker';
import { CollectionPicker } from './CollectionPicker';
import { TagPicker } from './TagPicker';

const jobStatus = {
  running: 'Importando',
  finished: 'Importación completa',
  failed: 'Importación con errores',
  cancelled: 'Importación cancelada',
  interrupted: 'Importación interrumpida',
} satisfies Record<TakeoutJob['status'], string>;

const entryStatus = {
  pending: 'Pendiente',
  finished: 'Conservado',
  failed: 'Con errores',
} as const;

export function TakeoutImport({ onImported }: { onImported: () => void }) {
  const [inbox, setInbox] = useState<TakeoutInbox>();
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<TakeoutPreview>();
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [cancelRequestedFor, setCancelRequestedFor] = useState<string>();
  const [entries, setEntries] = useState<
    {
      part: number;
      path: string;
      status: 'pending' | 'finished' | 'failed';
      errorCode: string | null;
    }[]
  >([]);
  const [entryOffset, setEntryOffset] = useState<number | null | undefined>(
    undefined,
  );
  const [reportError, setReportError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [destination, setDestination] = useState<'photos' | 'album'>('photos');
  const [albumIds, setAlbumIds] = useState<string[]>([]);
  const [tags, setTags] = useState<MediaTag[]>([]);
  const job = inbox?.jobs?.[0];
  const current = job ?? inbox?.active;
  const running = current?.status === 'running';
  const cancelling = running && job?.id === cancelRequestedFor && Boolean(job);
  const readInbox = useCallback(async (signal?: AbortSignal) => {
    try {
      const current = await api.takeoutInbox(signal);
      if (signal?.aborted) return;
      setInbox(current);
      setSelected((ids) =>
        ids.filter((id) => current.sources.some((source) => source.id === id)),
      );
    } catch (failure) {
      if (!signal?.aborted) setError(errorMessage(failure));
    }
  }, []);

  useEffect(() => {
    const request = new AbortController();
    void readInbox(request.signal);
    return () => request.abort();
  }, [readInbox]);
  useEffect(() => {
    if (!running || busy || uploading) return;
    const request = new AbortController();
    const timer = window.setInterval(
      () => void readInbox(request.signal),
      3000,
    );
    return () => {
      window.clearInterval(timer);
      request.abort();
    };
  }, [busy, readInbox, running, uploading]);
  useEffect(() => {
    if (
      current?.status === 'finished' ||
      current?.status === 'failed' ||
      current?.status === 'cancelled'
    )
      onImported();
  }, [current?.status, onImported]);

  async function submit(action: 'preview' | 'start') {
    setBusy(true);
    setError('');
    try {
      if (action === 'preview') setPreview(await api.previewTakeout(selected));
      else {
        await api.startTakeout(selected, {
          albumIds: destination === 'album' ? albumIds : undefined,
          tagIds: tags.map(({ id }) => id),
        });
        setPreview(undefined);
        await readInbox();
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function uploadFolder(body: FormData) {
    setUploading(true);
    setError('');
    try {
      await api.uploadTakeoutFolder(body);
      await readInbox();
      return true;
    } catch (failure) {
      setError(errorMessage(failure));
      return false;
    } finally {
      setUploading(false);
    }
  }

  async function recover(id: string, action: 'retry' | 'cancel') {
    setBusy(true);
    setError('');
    try {
      if (action === 'retry') {
        await api.retryTakeout(id);
        setCancelRequestedFor(undefined);
      } else {
        await api.cancelTakeout(id);
        setCancelRequestedFor(id);
      }
      await readInbox();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!job || job.status === 'running') {
      setEntries([]);
      setEntryOffset(undefined);
      return;
    }
    const request = new AbortController();
    setReportError('');
    void api
      .takeoutEntries(job.id, 0, request.signal)
      .then((report) => {
        if (request.signal.aborted) return;
        setEntries(report.items);
        setEntryOffset(report.nextOffset);
      })
      .catch((failure) => {
        if (!request.signal.aborted) setReportError(errorMessage(failure));
      });
    return () => request.abort();
  }, [job]);

  async function moreEntries() {
    if (!job || entryOffset === undefined || entryOffset === null) return;
    setBusy(true);
    setReportError('');
    try {
      const report = await api.takeoutEntries(job.id, entryOffset);
      setEntries((items) => [...items, ...report.items]);
      setEntryOffset(report.nextOffset);
    } catch (failure) {
      setReportError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function downloadReport() {
    if (!job) return;
    setDownloading(true);
    setReportError('');
    try {
      const items: (typeof entries)[number][] = [];
      let offset = 0;
      for (;;) {
        const report = await api.takeoutEntries(job.id, offset);
        items.push(...report.items);
        if (report.nextOffset === null) break;
        offset = report.nextOffset;
      }
      const blob = new Blob(
        [
          JSON.stringify(
            {
              jobId: job.id,
              status: job.status,
              total: job.total,
              completed: job.completed,
              failed: job.failed,
              entries: items,
            },
            null,
            2,
          ),
        ],
        { type: 'application/json' },
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `photos-importacion-${job.id}.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (failure) {
      setReportError(errorMessage(failure));
    } finally {
      setDownloading(false);
    }
  }

  const activeStep = preview
    ? 3
    : running
      ? 4
      : job && job.status !== 'running'
        ? 5
        : 1;

  return (
    <Panel className={styles.panel}>
      <h2>Importar desde Google Fotos</h2>
      <p>
        Elige la carpeta completa para conservar las fechas, los JSON y las
        agrupaciones de Google Fotos.
      </p>
      <ol className={styles.importSteps} aria-label="Pasos de la importación">
        {['Seleccionar', 'Analizar', 'Revisar', 'Importar', 'Organizar'].map(
          (label, index) => (
            <li
              key={label}
              className={
                index + 1 === activeStep ? styles.importStepActive : undefined
              }
              aria-current={index + 1 === activeStep ? 'step' : undefined}
            >
              <span
                className={
                  index + 1 === activeStep
                    ? `${styles.importStepNumber} ${styles.importStepNumberActive}`
                    : styles.importStepNumber
                }
              >
                {index + 1}
              </span>
              {label}
            </li>
          ),
        )}
      </ol>
      {error && <Feedback error>{error}</Feedback>}
      {!inbox && !error && <Feedback>Comprobando almacenamiento…</Feedback>}
      {!!inbox && !inbox.storageReady && (
        <Feedback>
          Abre Photos con Docker para activar el almacenamiento y la
          importación.
        </Feedback>
      )}
      {inbox?.storageReady && (
        <TakeoutFolderPicker
          disabled={busy || uploading || running}
          onUpload={uploadFolder}
        />
      )}
      {uploading && (
        <Feedback>
          Enviando la carpeta. Mantén esta pestaña abierta hasta que comience la
          importación.
        </Feedback>
      )}
      {current && (
        <div className={styles.job}>
          <Feedback>
            {cancelling ? 'Cancelación solicitada' : jobStatus[current.status]}
            {current.total > 0 &&
              ` · ${current.completed} de ${current.total} procesados`}
            {!!job?.failed && ` · ${job.failed} con errores`}
            {cancelling && '. Se conservan los archivos ya importados.'}
          </Feedback>
          {job && job.status !== 'finished' && inbox?.storageReady && (
            <div className={styles.actions}>
              {running ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy || uploading || cancelling}
                  onClick={() => void recover(job.id, 'cancel')}
                >
                  Cancelar importación
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy || uploading}
                  onClick={() => void recover(job.id, 'retry')}
                >
                  Reintentar importación
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {job && job.status !== 'running' && (
        <div className={styles.report}>
          <h3>Resultado de la importación</h3>
          <p>
            {job.completed} conservados · {job.failed} con errores · {job.total}{' '}
            entradas inventariadas
          </p>
          {reportError && <Feedback error>{reportError}</Feedback>}
          {entries.length > 0 && (
            <ul className={styles.entries}>
              {entries.map((entry) => (
                <li
                  key={`${entry.part}:${entry.path}`}
                  className={styles.entryRow}
                >
                  <span>
                    <strong>{entryStatus[entry.status]}</strong>
                    {entry.errorCode && ` · ${entry.errorCode}`}
                  </span>
                  <span className={styles.entryPath} title={entry.path}>
                    {entry.path}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className={styles.actions}>
            {entryOffset !== undefined && entryOffset !== null && (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => void moreEntries()}
              >
                Mostrar más entradas
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              disabled={downloading}
              onClick={() => void downloadReport()}
            >
              {downloading ? 'Preparando informe…' : 'Descargar informe JSON'}
            </Button>
            <ButtonLink
              variant="secondary"
              to={`/library?import=${encodeURIComponent(job.id)}`}
            >
              Organizar esta importación
            </ButtonLink>
          </div>
        </div>
      )}
      {inbox?.available && (
        <details>
          <summary>Importar ZIP o carpetas de la bandeja del servidor</summary>
          <p>
            La bandeja muestra las carpetas y los ZIP que hayas copiado a{' '}
            <code>takeout-inbox</code>.
          </p>
          {inbox.sources.length ? (
            <fieldset disabled={busy || uploading || running}>
              <legend>Elige la carpeta o las partes del mismo Takeout</legend>
              {inbox.sources.map(({ id, name, kind }) => (
                <div key={id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.includes(id)}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setPreview(undefined);
                        setSelected((ids) =>
                          checked
                            ? [...ids, id]
                            : ids.filter((value) => value !== id),
                        );
                      }}
                    />
                    {name} ({kind === 'folder' ? 'carpeta' : 'ZIP'})
                  </label>
                </div>
              ))}
            </fieldset>
          ) : (
            <Feedback>
              La bandeja está vacía. Copia el Takeout y actualiza la lista.
            </Feedback>
          )}
          {preview && (
            <Feedback>
              {preview.photos} fotos y {preview.videos} vídeos compatibles.
              {preview.unmatchedMedia > 0 &&
                ` Sin JSON asociado: ${preview.unmatchedMedia}.`}
              {preview.ambiguous > 0 &&
                ` JSON con coincidencias dudosas: ${preview.ambiguous}.`}
              {preview.media === 0 &&
                ' Selecciona la carpeta Takeout o Google Fotos completa.'}
              {preview.media > 0 &&
                ' Destino predeterminado: Solo en Fotografías.'}
            </Feedback>
          )}
          {(preview?.media ?? 0) > 0 && (
            <fieldset disabled={busy || uploading || running}>
              <legend>Destino de la importación</legend>
              <label>
                <input
                  type="radio"
                  name="import-destination"
                  checked={destination === 'photos'}
                  onChange={() => {
                    setDestination('photos');
                    setAlbumIds([]);
                  }}
                />{' '}
                Solo en Fotografías
              </label>
              <label>
                <input
                  type="radio"
                  name="import-destination"
                  checked={destination === 'album'}
                  onChange={() => setDestination('album')}
                />{' '}
                Añadir a álbumes existentes
              </label>
              {destination === 'album' && (
                <CollectionPicker
                  disabled={busy}
                  choice={{
                    kind: 'album',
                    selected: albumIds,
                    memberships: [],
                    onToggle: (id) =>
                      setAlbumIds((ids) =>
                        ids.includes(id)
                          ? ids.filter((value) => value !== id)
                          : [...ids, id],
                      ),
                  }}
                />
              )}
              <TagPicker selected={tags} onChange={setTags} />
            </fieldset>
          )}
          <div className={styles.actions}>
            <Button
              variant="secondary"
              disabled={busy || uploading || running}
              onClick={() => {
                setPreview(undefined);
                setError('');
                void readInbox();
              }}
            >
              Actualizar lista
            </Button>
            <Button
              type="button"
              disabled={busy || uploading || running || !selected.length}
              onClick={() => void submit('preview')}
            >
              {busy && !preview ? 'Revisando…' : 'Revisar contenido'}
            </Button>
            {!!preview?.media && (
              <Button
                disabled={busy || uploading || running}
                onClick={() => void submit('start')}
              >
                Iniciar importación
              </Button>
            )}
          </div>
        </details>
      )}
    </Panel>
  );
}

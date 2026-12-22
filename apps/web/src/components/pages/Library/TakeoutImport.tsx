import type {
  MediaTag,
  TakeoutDestinations,
  TakeoutEntries,
  TakeoutInbox,
  TakeoutJob,
  TakeoutPreview,
} from '@photos/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, canManageLibrary, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Icon, type IconName } from '../../core/Icon';
import { Panel } from '../../core/Panel';
import { ImportProgress, jobStatus, sourceNames } from './ImportProgress';
import styles from './LibraryUpload.module.css';
import { TakeoutFolderPicker } from './TakeoutFolderPicker';
import { appendFolderFile } from './takeoutFolderForm';

import { TakeoutReport } from './TakeoutReport';
import { TakeoutDestination } from './TakeoutDestination';

const importSources = [
  {
    id: 'local',
    icon: 'folder',
    title: 'Una carpeta de mi ordenador',
    description: 'Fotografías y vídeos guardados en una carpeta o disco.',
  },
  {
    id: 'takeout',
    icon: 'photos',
    title: 'Google Fotos — Carpeta exportada',
    description:
      'Exportación descomprimida. Conserva los archivos JSON junto a las fotografías.',
  },
  {
    id: 'zip',
    icon: 'archive',
    title: 'Google Fotos — Archivos ZIP',
    description: 'Uno o varios archivos de Google Takeout sin descomprimir.',
  },
] as const satisfies readonly {
  id: string;
  icon: IconName;
  title: string;
  description: string;
}[];

export function TakeoutImport({
  onImported,
  filesOnly = false,
  importId,
}: {
  onImported: () => void;
  filesOnly?: boolean;
  importId?: string;
}) {
  const [source, setSource] = useState<(typeof importSources)[number]['id']>();
  const [localFiles, setLocalFiles] = useState<File[]>([]);
  const [zipFiles, setZipFiles] = useState<FileList>();
  const [inbox, setInbox] = useState<TakeoutInbox>();
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<TakeoutPreview>();
  const [busy, setBusy] = useState(false);
  const [transfer, setUploading] = useState<'folder' | 'archive'>();
  const uploading = Boolean(transfer);
  const [analyzing, setAnalyzing] = useState(false);
  const [historyId, setHistoryId] = useState(importId ?? '');
  const [linkedJob, setLinkedJob] = useState<TakeoutJob>();
  const [olderJobs, setOlderJobs] = useState<TakeoutJob[]>([]);
  const [historyOffset, setHistoryOffset] = useState<number | null>(20);
  const [archiveId, setArchiveId] = useState('');
  const [folderId, setFolderId] = useState('');
  const [archivePart, setArchivePart] = useState('');
  const [error, setError] = useState('');
  const [cancelRequestedFor, setCancelRequestedFor] = useState<string>();
  const [report, setReport] = useState<TakeoutEntries & { jobId: string }>();
  const [reportError, setReportError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [destination, setDestination] = useState<
    'photos' | 'album' | 'new' | 'folders'
  >('photos');
  const [newAlbumName, setNewAlbumName] = useState('');
  const [albumIds, setAlbumIds] = useState<string[]>([]);
  const [tags, setTags] = useState<MediaTag[]>([]);
  const jobs = [
    ...(inbox?.jobs ?? []),
    ...(linkedJob && !inbox?.jobs?.some(({ id }) => id === linkedJob.id)
      ? [linkedJob]
      : []),
    ...olderJobs.filter(
      (old) =>
        old.id !== linkedJob?.id &&
        !inbox?.jobs?.some(({ id }) => id === old.id),
    ),
  ];
  const job = jobs.find(({ id }) => id === historyId);
  useEffect(() => {
    if (!importId) return;
    const active = new AbortController();
    void api.takeoutJob(importId, active.signal).then(
      (value) => {
        if (!active.signal.aborted) setLinkedJob(value);
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, [importId]);
  const archive = inbox?.preparations?.find(({ id }) => id === archiveId);
  const activeJob = inbox?.jobs?.find(({ status }) => status === 'running');
  const current = job ?? activeJob;
  const running = Boolean(activeJob) || inbox?.active?.status === 'running';
  const selectedRunning = current?.status === 'running';
  const cancelling = selectedRunning && current?.id === cancelRequestedFor;
  const entries = report?.jobId === job?.id ? (report?.items ?? []) : [];
  const entryOffset =
    report?.jobId === job?.id ? report?.nextOffset : undefined;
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
    setAnalyzing(action === 'preview');
    setError('');
    try {
      if (action === 'preview') {
        setDestination('photos');
        setAlbumIds([]);
        setTags([]);
        setPreview(
          archiveId
            ? await api.analyzeTakeoutArchives(archiveId)
            : await api.previewTakeout(selected),
        );
      } else {
        const options: TakeoutDestinations = {
          albumIds: destination === 'album' ? albumIds : undefined,
          tagIds: tags.map(({ id }) => id),
          newAlbumName: destination === 'new' ? newAlbumName.trim() : undefined,
          preserveFolders: destination === 'folders' ? true : undefined,
        };
        const { id } = archiveId
          ? await api.confirmTakeoutArchives(archiveId, options)
          : folderId
            ? await api.confirmTakeoutFolder(folderId, options)
            : await api.startTakeout(selected, {
                ...options,
                revision: preview?.revision,
              });
        setArchiveId('');
        setFolderId('');
        setHistoryId(id);
        setPreview(undefined);
        await readInbox();
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
      setAnalyzing(false);
    }
  }

  async function uploadFolder(body: FormData) {
    setUploading('folder');
    setHistoryId('');
    setArchiveId('');
    setFolderId('');
    setPreview(undefined);
    setDestination('photos');
    setAlbumIds([]);
    setTags([]);
    setError('');
    try {
      const { id, preview } = await api.uploadTakeoutFolder(body);
      setFolderId(id);
      setPreview(preview);
      await readInbox();
      return true;
    } catch (failure) {
      setError(errorMessage(failure));
      return false;
    } finally {
      setUploading(undefined);
    }
  }

  async function uploadArchives(files: FileList | null) {
    const chosen = Array.from(files ?? []);
    if (!chosen.length) return;
    if (
      chosen.length > 128 ||
      chosen.some((file) => !/\.zip$/i.test(file.name)) ||
      chosen.reduce((total, file) => total + file.size, 0) > 128 * 1024 ** 3
    ) {
      setError('Elige hasta 128 ZIP con un total máximo de 128 GiB.');
      return;
    }
    setUploading('archive');
    setHistoryId('');
    setFolderId('');
    setPreview(undefined);
    setSelected([]);
    setError('');
    try {
      const parts =
        archive?.parts ??
        chosen.map(({ name, size }) => ({ name, size, received: false }));
      if (
        chosen.some(
          ({ name, size }) =>
            !parts.some((part) => part.name === name && part.size === size),
        )
      )
        throw new Error(
          'Elige los archivos que coinciden con el nombre y el tamaño de las partes de esta preparación.',
        );
      const id =
        archive?.id ??
        (
          await api.prepareTakeoutArchives(
            parts.map(({ name, size }) => ({ name, size })),
          )
        ).id;
      setArchiveId(id);
      for (const [index, part] of parts.entries()) {
        const file = chosen.find(
          ({ name, size }) => part.name === name && part.size === size,
        );
        if (part.received || !file) continue;
        setArchivePart(part.name);
        const body = new FormData();
        body.append('part:0', file, file.name);
        await api.uploadTakeoutArchivePart(id, index, body);
        await readInbox();
      }
    } catch (failure) {
      setError(errorMessage(failure));
      await readInbox();
    } finally {
      setArchivePart('');
      setUploading(undefined);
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
    if (!job || job.status === 'running') return;
    const request = new AbortController();
    setReportError('');
    void api
      .takeoutEntries(job.id, 0, request.signal)
      .then((report) => {
        if (request.signal.aborted) return;
        setReport({ ...report, jobId: job.id });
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
      const next = await api.takeoutEntries(job.id, entryOffset);
      setReport({
        jobId: job.id,
        items: [...entries, ...next.items],
        nextOffset: next.nextOffset,
      });
    } catch (failure) {
      setReportError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function moreJobs() {
    if (historyOffset === null) return;
    setBusy(true);
    try {
      const { items, nextOffset } = await api.takeoutHistory(historyOffset);
      setOlderJobs((loaded) => [
        ...loaded,
        ...items.filter((item) => !loaded.some(({ id }) => id === item.id)),
      ]);
      setHistoryOffset(nextOffset);
    } catch (failure) {
      setError(errorMessage(failure));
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
              results: job.results,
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

  const activeStep =
    uploading || analyzing
      ? 2
      : preview
        ? 3
        : selectedRunning
          ? 4
          : job
            ? 5
            : 1;

  return (
    <Panel className={`${styles.panel} ${styles.importWizard}`}>
      <h2>
        {filesOnly
          ? 'Importar archivos individuales'
          : 'Importar fotografías y vídeos'}
      </h2>
      <p>
        {filesOnly
          ? 'Elige los archivos que quieres revisar antes de guardarlos.'
          : 'Elige de dónde vienen tus recuerdos.'}
      </p>
      <ol className={styles.importSteps} aria-label="Pasos de la importación">
        {['Origen', 'Analizar', 'Revisar', 'Importar', 'Organizar'].map(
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
      {inbox?.storageReady && !current && !preview && (
        <>
          {!filesOnly && (
            <fieldset
              className={styles.sourceCards}
              disabled={busy || uploading || running}
            >
              <legend>Origen de los archivos</legend>
              {importSources.map(({ id, icon, title, description }) => (
                <label key={id} className={styles.sourceCard}>
                  <input
                    type="radio"
                    name="import-source"
                    value={id}
                    checked={source === id}
                    onChange={() => {
                      setSource(id);
                      setLocalFiles([]);
                      setZipFiles(undefined);
                      setArchiveId('');
                      setFolderId('');
                      setError('');
                    }}
                  />
                  <Icon name={icon} />
                  <strong>{title}</strong>
                  <span>{description}</span>
                </label>
              ))}
            </fieldset>
          )}
          {(source || filesOnly) && (
            <div className={styles.fileZone}>
              {source === 'takeout' && !!inbox.folders?.length && (
                <label>
                  Carpetas preparadas
                  <select
                    value={folderId}
                    disabled={busy || uploading || running}
                    onChange={(event) => {
                      const folder = inbox.folders?.find(
                        ({ id }) => id === event.currentTarget.value,
                      );
                      setFolderId(folder?.id ?? '');
                      setPreview(folder?.preview ?? undefined);
                      setDestination('photos');
                      setAlbumIds([]);
                      setTags([]);
                      setArchiveId('');
                      setHistoryId('');
                      setSelected([]);
                    }}
                  >
                    <option value="">Elige una carpeta preparada</option>
                    {inbox.folders.map(({ id, preview, expiresAt }) => (
                      <option key={id} value={id}>
                        {preview
                          ? `${preview.photos} fotos y ${preview.videos} vídeos`
                          : 'Carpeta incompleta o con incidencias'}{' '}
                        · Periodo inicial hasta{' '}
                        {new Date(expiresAt).toLocaleString('es')}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {folderId &&
                inbox.folders?.some(
                  (folder) => folder.id === folderId && !folder.preview,
                ) && (
                  <Feedback>
                    Esta carpeta sigue pendiente. Conserva tus archivos de
                    origen y vuelve a seleccionar la carpeta.
                  </Feedback>
                )}
              {source === 'takeout' && (
                <TakeoutFolderPicker
                  disabled={busy || uploading || running}
                  onUpload={uploadFolder}
                />
              )}
              {(filesOnly || source === 'local') && (
                <>
                  <label htmlFor="normal-folder">
                    {filesOnly
                      ? 'Seleccionar archivos'
                      : 'Seleccionar una carpeta normal'}
                  </label>
                  <input
                    id="normal-folder"
                    type="file"
                    webkitdirectory={filesOnly ? undefined : ''}
                    multiple
                    disabled={busy || uploading || running}
                    onChange={(event) =>
                      setLocalFiles(Array.from(event.currentTarget.files ?? []))
                    }
                  />
                  {!!localFiles.length && (
                    <p role="status">
                      {localFiles.length} archivos seleccionados
                    </p>
                  )}
                  <Button
                    disabled={
                      !localFiles.length || busy || uploading || running
                    }
                    onClick={() => {
                      const body = new FormData();
                      for (const file of localFiles)
                        appendFolderFile(
                          body,
                          file,
                          file.webkitRelativePath || file.name,
                        );
                      void uploadFolder(body);
                    }}
                  >
                    Analizar archivos
                  </Button>
                </>
              )}
              {source === 'zip' && (
                <>
                  {!!inbox.preparations?.length && (
                    <label>
                      Preparaciones ZIP
                      <select
                        value={archiveId}
                        disabled={busy || uploading || running}
                        onChange={(event) => {
                          setArchiveId(event.currentTarget.value);
                          setZipFiles(undefined);
                          setFolderId('');
                          setPreview(undefined);
                          setHistoryId('');
                          setSelected([]);
                          setError('');
                        }}
                      >
                        <option value="">Nueva preparación</option>
                        {inbox.preparations.map(({ id, parts }) => (
                          <option key={id} value={id}>
                            {parts[0]?.name} ·{' '}
                            {parts.filter(({ received }) => received).length}/
                            {parts.length}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {archive && (
                    <div>
                      <progress
                        aria-label="Partes ZIP recibidas"
                        max={archive.parts.length}
                        value={
                          archive.parts.filter(({ received }) => received)
                            .length
                        }
                      />
                      <ul>
                        {archive.parts.map(({ name, received }) => (
                          <li key={name}>
                            {name} · {received ? 'Recibida' : 'Pendiente'}
                          </li>
                        ))}
                      </ul>
                      <p>
                        Periodo inicial hasta{' '}
                        {new Date(archive.expiresAt).toLocaleString('es')}.
                        Conserva tus ZIP de origen.
                      </p>
                      {archive.parts.every(({ received }) => received) && (
                        <Button
                          disabled={busy || uploading || running}
                          onClick={() => void submit('preview')}
                        >
                          Revisar contenido de los ZIP
                        </Button>
                      )}
                    </div>
                  )}
                  <label htmlFor="takeout-archives">
                    {archive
                      ? 'Seleccionar partes ZIP pendientes'
                      : 'Seleccionar uno o varios ZIP de Google Takeout'}
                  </label>
                  <input
                    id="takeout-archives"
                    type="file"
                    accept=".zip,application/zip"
                    multiple
                    disabled={busy || uploading || running}
                    onChange={(event) => {
                      setZipFiles(event.currentTarget.files ?? undefined);
                    }}
                  />
                  {!!zipFiles?.length && (
                    <p role="status">{zipFiles.length} ZIP seleccionados</p>
                  )}
                  <Button
                    disabled={!zipFiles?.length || busy || uploading || running}
                    onClick={() => {
                      void uploadArchives(zipFiles ?? null);
                      setZipFiles(undefined);
                    }}
                  >
                    {archive
                      ? 'Enviar partes seleccionadas'
                      : 'Preparar archivos ZIP'}
                  </Button>
                </>
              )}
            </div>
          )}
        </>
      )}
      {preview && !current && (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            onClick={() => {
              setPreview(undefined);
              setSelected([]);
              setFolderId('');
              setArchiveId('');
            }}
          >
            Cambiar origen
          </Button>
        </div>
      )}
      {uploading && (
        <Feedback>
          {transfer === 'archive'
            ? archivePart
              ? `Enviando ${archivePart}.`
              : 'Preparando el envío de ZIP.'
            : 'Enviando la carpeta.'}{' '}
          Mantén esta pestaña abierta hasta que termine el envío.
        </Feedback>
      )}
      {analyzing && (
        <Feedback>
          Analizando{' '}
          {archiveId ? 'las partes ZIP' : 'el contenido de la bandeja'}…
        </Feedback>
      )}
      {!!jobs.length && (
        <details className={styles.report}>
          <summary>Historial de importaciones</summary>
          <label>
            Abrir informe
            <select
              aria-label="Historial de importaciones"
              value={historyId}
              disabled={busy || uploading || downloading}
              onChange={(event) => {
                setHistoryId(event.currentTarget.value);
                setReport(undefined);
                setReportError('');
                setPreview(undefined);
              }}
            >
              <option value="">Elige una importación</option>
              {jobs.map((item) => (
                <option key={item.id} value={item.id}>
                  {sourceNames[item.kind]} · {jobStatus[item.status]} ·{' '}
                  {item.updatedAt
                    ? new Date(item.updatedAt).toLocaleString('es')
                    : item.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
          {inbox?.jobs?.length === 20 && historyOffset !== null && (
            <div>
              <Button
                variant="secondary"
                disabled={busy || uploading}
                onClick={() => void moreJobs()}
              >
                Mostrar trabajos anteriores
              </Button>
            </div>
          )}
        </details>
      )}
      {current && (
        <ImportProgress
          current={current}
          cancelling={cancelling}
          busy={busy || uploading}
          running={running}
          storageReady={Boolean(inbox?.storageReady)}
          onBack={() => setHistoryId('')}
          onRecover={(id, action) => void recover(id, action)}
        />
      )}
      {job && job.status !== 'running' && (
        <TakeoutReport
          job={job}
          reportError={reportError}
          entries={entries}
          entryOffset={entryOffset}
          busy={busy}
          moreEntries={moreEntries}
          downloading={downloading}
          downloadReport={downloadReport}
        />
      )}
      {inbox?.available && !filesOnly && !current && !preview && (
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
                  <label className={styles.checkLine}>
                    <input
                      type="checkbox"
                      checked={selected.includes(id)}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setPreview(undefined);
                        setHistoryId('');
                        setArchiveId('');
                        setFolderId('');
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
          <div className={styles.actions}>
            <Button
              variant="secondary"
              disabled={busy || uploading || running}
              onClick={() => void readInbox()}
            >
              Actualizar lista
            </Button>
            <Button
              disabled={busy || uploading || running || !selected.length}
              onClick={() => void submit('preview')}
            >
              Revisar contenido
            </Button>
          </div>
        </details>
      )}
      {preview && (
        <Feedback>
          {preview.photos} fotos y {preview.videos} vídeos compatibles.
          {preview.unmatchedMedia > 0 &&
            ` Sin JSON asociado: ${preview.unmatchedMedia}.`}
          {preview.ambiguous > 0 &&
            ` JSON con coincidencias dudosas: ${preview.ambiguous}.`}
          {!!preview.scanned && ` Entradas inventariadas: ${preview.scanned}.`}
          {preview.media === 0 &&
            ' Puedes guardar el informe de los archivos encontrados.'}
          {preview.media > 0 && ' Destino predeterminado: Solo en Fotografías.'}
        </Feedback>
      )}
      {preview && !canManageLibrary() && (
        <p>La administración revisará los archivos antes de publicarlos.</p>
      )}
      {canManageLibrary() && (preview?.media ?? 0) > 0 && (
        <TakeoutDestination
          destination={destination}
          setDestination={setDestination}
          albumIds={albumIds}
          setAlbumIds={setAlbumIds}
          tags={tags}
          setTags={setTags}
          busy={busy}
          uploading={uploading}
          running={running}
          preview={preview}
          newAlbumName={newAlbumName}
          setNewAlbumName={setNewAlbumName}
        />
      )}
      <div className={styles.actions}>
        {preview && (
          <Button
            disabled={
              busy ||
              uploading ||
              running ||
              (destination === 'album' && !albumIds.length) ||
              (destination === 'new' && !newAlbumName.trim())
            }
            onClick={() => void submit('start')}
          >
            {preview.media
              ? canManageLibrary()
                ? 'Iniciar importación'
                : 'Enviar aportación'
              : 'Guardar informe'}
          </Button>
        )}
      </div>
    </Panel>
  );
}

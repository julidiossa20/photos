import {
  type DocumentFolder,
  unsupportedDocumentMessage,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { CheckboxField } from '@photos/ui/CheckboxField';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { Icon, type IconName } from '@photos/ui/Icon';
import { IconButton } from '@photos/ui/IconButton';
import {
  type Operation,
  OperationProgress,
  useTransferRate,
} from '@photos/ui/OperationProgress';
import { useEffect, useId, useRef, useState } from 'react';
import { api, message } from './api';
import { sizeLabel } from './documentLabels';
import {
  type Checkpoint,
  fileKey,
  retrieve,
  store,
  type UploadMode,
} from './uploadCheckpoint';
import {
  collectDropped,
  fromFiles,
  importLabel,
  splitBatch,
  type UploadSource,
  uploadBatchLimit,
} from './uploadFiles';

type UploadItem = UploadSource & {
  id: string;
  state: 'waiting' | 'queued' | 'sending' | 'done' | 'failed';
  loaded: number;
  note?: string;
};

const inboxName = 'bandeja de entrada';
const steps = ['Archivos', 'Destino', 'Subida'];
const stateLabels: Record<UploadItem['state'], string> = {
  waiting: 'Por enviar',
  queued: 'En cola',
  sending: 'Enviando',
  done: 'Guardado',
  failed: 'Error',
};

/** Why a file cannot be sent at all; such files are listed but never uploaded. */
export function uploadRejection(file: File) {
  if (file.size === 0) return 'El archivo está vacío y no se puede subir.';
  return unsupportedDocumentMessage(file.name);
}

function toItem(source: UploadSource): UploadItem {
  const note = uploadRejection(source.file);
  return {
    ...source,
    id: crypto.randomUUID(),
    state: note ? 'failed' : 'waiting',
    loaded: 0,
    note,
  };
}

function ModeCard({
  icon,
  title,
  text,
  checked,
  select,
}: {
  icon: IconName;
  title: string;
  text: string;
  checked: boolean;
  select(): void;
}) {
  return (
    <label className="documents-choice-card">
      <input
        type="radio"
        name="upload-mode"
        checked={checked}
        onChange={select}
      />
      <Icon name={icon} />
      <span>
        <strong>{title}</strong>
        <small>{text}</small>
      </span>
    </label>
  );
}

export function Upload({
  folders,
  selected,
  context,
  admin = false,
  close,
  changed,
  organize,
}: {
  folders: DocumentFolder[];
  selected: string;
  context: string;
  /** Administrators can create the shared inbox folder on the first upload. */
  admin?: boolean;
  close(): void;
  changed(): void;
  /** Opens the organizer filtered by the import that just finished. */
  organize?(batch: string): void;
}) {
  const inboxAvailable =
    admin ||
    folders.some(
      (folder) => !folder.parentId && folder.name.toLowerCase() === inboxName,
    );
  const [previous, setPrevious] = useState(() => retrieve(context));
  const [destination, setDestination] = useState(
    selected ||
      (folders.some((folder) => folder.id === previous?.destination)
        ? (previous?.destination ?? '')
        : ''),
  );
  const [items, setItems] = useState<UploadItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [preserve, setPreserve] = useState(previous?.preserve ?? true);
  const [chosenMode, setMode] = useState<UploadMode>(previous?.mode ?? 'inbox');
  const [batch, setBatch] = useState<string>();
  const [cancelled, setCancelled] = useState(false);
  const [queued, setQueued] = useState<UploadSource[]>([]);
  const [unreadable, setUnreadable] = useState<string[]>([]);
  const [readError, setReadError] = useState('');
  const controller = useRef<AbortController>(null);
  const summaryId = useId();
  useEffect(() => () => controller.current?.abort(), []);
  // Uploads without a folder always wait in the inbox.
  const mode: UploadMode = destination ? chosenMode : 'inbox';
  const canSend = Boolean(destination) || inboxAvailable;

  function add(sources: UploadSource[]) {
    if (busy || sources.length === 0) return;
    setCancelled(false);
    // Large selections are split into batches instead of dropping files.
    const { accepted, queued: rest } = splitBatch(sources, items.length);
    if (rest.length) setQueued((current) => [...current, ...rest]);
    setItems((current) => [...current, ...accepted.map(toItem)]);
  }
  function nextBatch() {
    if (busy) return;
    const kept = items.filter((item) => item.state !== 'done');
    const { accepted, queued: rest } = splitBatch(queued, kept.length);
    setItems([...kept, ...accepted.map(toItem)]);
    setQueued(rest);
    setAttempted(false);
  }
  function drop(data: DataTransfer) {
    setReadError('');
    collectDropped(data).then(
      (result) => {
        setUnreadable((current) => [...current, ...result.unreadable]);
        add(result.sources);
      },
      (failure) =>
        setReadError(
          `No pudimos leer lo que soltaste: ${message(failure)} Prueba con «Seleccionar archivos» o «Seleccionar carpeta».`,
        ),
    );
  }
  function update(id: string, change: Partial<UploadItem>) {
    setItems((current) =>
      current.map((entry) =>
        entry.id === id ? { ...entry, ...change } : entry,
      ),
    );
  }
  const sendable = (item: UploadItem) =>
    item.state !== 'done' && !uploadRejection(item.file);

  async function send() {
    if (controller.current || !canSend || !items.some(sendable)) return;
    const active = new AbortController();
    controller.current = active;
    setBusy(true);
    setAttempted(true);
    setCancelled(false);
    const resumed =
      previous?.destination === destination &&
      previous.preserve === preserve &&
      (previous.mode ?? 'inbox') === mode
        ? previous
        : undefined;
    const importBatch = batch ?? resumed?.batch ?? crypto.randomUUID();
    setBatch(importBatch);
    const label = importLabel(items.filter(sendable));
    const checkpoint: Checkpoint = {
      context,
      destination,
      preserve,
      mode,
      batch: importBatch,
      ids: { ...resumed?.ids },
    };
    const order = new Map<string, number>();
    let remaining = items.filter(sendable).length;
    try {
      for (const item of items) {
        if (active.signal.aborted) break;
        const keyBase = JSON.stringify([
          item.path,
          item.file.name,
          item.file.size,
          item.file.lastModified,
        ]);
        const ordinal = order.get(keyBase) ?? 0;
        order.set(keyBase, ordinal + 1);
        if (!sendable(item)) continue;
        let id = item.id;
        if (context && crypto.subtle) {
          const key = await fileKey(item.file, item.path, ordinal);
          id = checkpoint.ids[key] ?? id;
          checkpoint.ids[key] = id;
          store(checkpoint);
        }
        const parameters = new URLSearchParams({
          mode,
          batch: importBatch,
          batchLabel: label,
        });
        if (destination) parameters.set('folder', destination);
        if (item.path.includes('/')) {
          parameters.set('sourcePath', item.path);
          if (preserve) parameters.set('preserveFolders', '1');
        }
        update(item.id, { state: 'sending', loaded: 0, note: undefined });
        try {
          // The shared client waits and resends on 429; it reports that wait as queued.
          const result = await api.documentUpload<{ pending: boolean }>(
            parameters,
            item.file,
            id,
            active.signal,
            (loaded, _total, queued) =>
              update(
                item.id,
                queued
                  ? {
                      state: 'queued',
                      loaded: 0,
                      note: 'En cola: se enviará automáticamente en unos segundos.',
                    }
                  : { state: 'sending', loaded, note: undefined },
              ),
          );
          update(item.id, {
            state: 'done',
            loaded: item.file.size,
            note: result?.pending
              ? 'Pendiente de revisión'
              : mode === 'inbox'
                ? 'En la bandeja de entrada'
                : 'Guardado en la carpeta',
          });
          changed();
          remaining--;
        } catch (error) {
          if (active.signal.aborted) {
            update(item.id, { state: 'waiting', loaded: 0 });
            break;
          }
          // One failure never stops the rest of the batch.
          update(item.id, { state: 'failed', loaded: 0, note: message(error) });
        }
      }
    } finally {
      if (remaining === 0) {
        store();
        setPrevious(undefined);
      } else if (context) setPrevious(checkpoint);
      setBusy(false);
      controller.current = null;
    }
  }

  const uploadable = items.filter((item) => !uploadRejection(item.file));
  const done = items.filter((item) => item.state === 'done').length;
  const failed = items.filter((item) => item.state === 'failed').length;
  const waiting = items.filter((item) => item.state === 'waiting').length;
  const retryable = items.some(
    (item) => item.state === 'failed' && !uploadRejection(item.file),
  );
  const totalBytes = uploadable.reduce((sum, item) => sum + item.file.size, 0);
  const sentBytes = uploadable.reduce(
    (sum, item) => sum + (item.state === 'done' ? item.file.size : item.loaded),
    0,
  );
  const hasFolders = items.some((item) => item.path.includes('/'));
  const step = items.length === 0 ? 0 : attempted ? 2 : 1;
  const finished = attempted && !busy && waiting === 0 && items.length > 0;
  const folderName = folders.find((folder) => folder.id === destination)?.name;
  const locked = busy || done > 0;
  const rate = useTransferRate(busy ? sentBytes : undefined);
  const operation: Operation = {
    id: 'upload',
    name: 'Subida de documentos',
    icon: 'upload',
    status: busy
      ? 'running'
      : cancelled
        ? 'cancelled'
        : finished
          ? failed > 0
            ? 'failed'
            : 'completed'
          : 'queued',
    completedItems: done,
    totalItems: uploadable.length,
    transferredBytes: sentBytes,
    totalBytes,
    bytesPerSecond: rate,
  };

  return (
    <Dialog
      title="Subir documentos"
      onClose={() => {
        if (!busy) close();
      }}
      wide
    >
      <div className="documents-wizard">
        <ol className="documents-stepper" aria-label="Pasos de la subida">
          {steps.map((label, index) => (
            <li
              key={label}
              data-state={
                index < step ? 'done' : index === step ? 'current' : undefined
              }
              aria-current={index === step ? 'step' : undefined}
            >
              <span aria-hidden="true">
                {index < step ? <Icon name="check" /> : index + 1}
              </span>
              {label}
            </li>
          ))}
        </ol>
        <div className="documents-wizard-layout">
          <div className="documents-wizard-main">
            {previous && items.length === 0 && (
              <Feedback>
                Puedes reanudar la incorporación anterior. Elige de nuevo sus
                archivos para comprobar cuáles quedaron guardados.
                <Button
                  type="button"
                  variant="subtle"
                  onClick={() => {
                    store();
                    setPrevious(undefined);
                  }}
                >
                  Empezar una carga nueva
                </Button>
              </Feedback>
            )}
            <section className="documents-wizard-card">
              <h3>1. Elige qué subir</h3>
              <div className="documents-source-cards">
                <label className="documents-choice-card">
                  <input
                    className="documents-hidden-input"
                    aria-label="Seleccionar archivos"
                    type="file"
                    multiple
                    disabled={busy}
                    onChange={(event) => {
                      add(fromFiles(event.currentTarget.files ?? []));
                      event.currentTarget.value = '';
                    }}
                  />
                  <Icon name="document" />
                  <span>
                    <strong>Seleccionar archivos</strong>
                    <small>Uno o varios documentos sueltos.</small>
                  </span>
                </label>
                <label className="documents-choice-card">
                  <input
                    className="documents-hidden-input"
                    aria-label="Seleccionar carpeta"
                    type="file"
                    {...{ webkitdirectory: '' }}
                    disabled={busy}
                    onChange={(event) => {
                      add(fromFiles(event.currentTarget.files ?? []));
                      event.currentTarget.value = '';
                    }}
                  />
                  <Icon name="folder" />
                  <span>
                    <strong>Seleccionar carpeta</strong>
                    <small>
                      Sube todo su contenido y conserva las subcarpetas.
                    </small>
                  </span>
                </label>
                {/* biome-ignore lint/a11y/noStaticElementInteractions: Dropping is optional; both cards above offer the same choice from the keyboard. */}
                <div
                  className="documents-choice-card documents-dropzone"
                  data-active={dragging || undefined}
                  onDragEnter={(event) => {
                    event.preventDefault();
                    setDragging(true);
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDragLeave={(event) => {
                    if (
                      !event.currentTarget.contains(event.relatedTarget as Node)
                    )
                      setDragging(false);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    drop(event.dataTransfer);
                  }}
                >
                  <Icon name="upload" />
                  <span>
                    <strong>Arrastrar y soltar</strong>
                    <small>Suelta aquí archivos o carpetas de tu equipo.</small>
                  </span>
                </div>
              </div>
              {readError && <Feedback error>{readError}</Feedback>}
              {unreadable.length > 0 && (
                <Feedback error>
                  El navegador no dejó leer {unreadable.length}{' '}
                  {unreadable.length === 1 ? 'elemento' : 'elementos'}:{' '}
                  {unreadable.slice(0, 5).join(', ')}
                  {unreadable.length > 5 && ' y otros'}. Vuelve a soltarlos o
                  usa «Seleccionar carpeta».
                  <Button
                    type="button"
                    variant="subtle"
                    onClick={() => setUnreadable([])}
                  >
                    Entendido
                  </Button>
                </Feedback>
              )}
              {queued.length > 0 && (
                <Feedback>
                  Cada carga admite {uploadBatchLimit.toLocaleString('es')}{' '}
                  archivos. Hay {queued.length.toLocaleString('es')}{' '}
                  {queued.length === 1 ? 'archivo' : 'archivos'} en espera para
                  el siguiente lote; no se ha omitido ninguno.
                  {!busy && waiting === 0 && (
                    <Button type="button" variant="subtle" onClick={nextBatch}>
                      Preparar el siguiente lote
                    </Button>
                  )}
                </Feedback>
              )}
            </section>
            <section className="documents-wizard-card">
              <h3>2. Elige el destino</h3>
              <label className="documents-wizard-field">
                Carpeta de destino{inboxAvailable ? ' (opcional)' : ''}
                <select
                  value={destination}
                  disabled={locked}
                  onChange={(event) =>
                    setDestination(event.currentTarget.value)
                  }
                >
                  <option value="" disabled={!inboxAvailable}>
                    {inboxAvailable
                      ? 'Bandeja de entrada (sin carpeta)'
                      : 'Elige una carpeta'}
                  </option>
                  {folders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </select>
              </label>
              {destination ? (
                <fieldset className="documents-choice-group" disabled={locked}>
                  <legend>Qué hacer con los documentos</legend>
                  <ModeCard
                    icon="inbox"
                    title="Bandeja de entrada"
                    text="Quedan en la carpeta y pendientes de organizar desde Organizar."
                    checked={mode === 'inbox'}
                    select={() => setMode('inbox')}
                  />
                  <ModeCard
                    icon="folder"
                    title="Directamente a la carpeta"
                    text="Se consideran organizados desde el principio."
                    checked={mode === 'folder'}
                    select={() => setMode('folder')}
                  />
                </fieldset>
              ) : (
                <p className="documents-wizard-hint">
                  {inboxAvailable
                    ? 'Sin carpeta, los documentos se guardan en «Bandeja de entrada» y quedan pendientes de revisión en Organizar.'
                    : 'Debes seleccionar una carpeta de destino: tu cuenta no puede usar la bandeja de entrada general.'}
                </p>
              )}
              {hasFolders && (
                <CheckboxField
                  label="Conservar las subcarpetas si puedo organizarlas"
                  checked={preserve}
                  disabled={locked}
                  onChange={(event) => setPreserve(event.currentTarget.checked)}
                />
              )}
            </section>
            {items.length > 0 && (
              <section className="documents-wizard-card">
                <h3>3. Archivos</h3>
                <ul className="documents-upload-results">
                  {items.map((item) => (
                    <li key={item.id} data-state={item.state}>
                      <span className="documents-upload-name">
                        <strong>{item.path}</strong>
                        <small>
                          {sizeLabel(item.file.size)} ·{' '}
                          {item.note ?? stateLabels[item.state]}
                        </small>
                      </span>
                      {item.state === 'sending' && (
                        <progress
                          aria-label={`Progreso de ${item.path}`}
                          value={item.loaded}
                          max={item.file.size}
                        />
                      )}
                      {!busy && item.state !== 'done' && (
                        <IconButton
                          icon="close"
                          label={`Quitar ${item.path}`}
                          onClick={() =>
                            setItems((current) =>
                              current.filter((entry) => entry.id !== item.id),
                            )
                          }
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
          <aside
            className="documents-wizard-summary"
            aria-labelledby={summaryId}
          >
            <h3 id={summaryId}>Resumen</h3>
            <dl>
              <div>
                <dt>Archivos</dt>
                <dd>{items.length}</dd>
              </div>
              {queued.length > 0 && (
                <div>
                  <dt>En espera</dt>
                  <dd>{queued.length}</dd>
                </div>
              )}
              {(failed > 0 || unreadable.length > 0) && (
                <div>
                  <dt>Rechazados</dt>
                  <dd>{failed + unreadable.length}</dd>
                </div>
              )}
              <div>
                <dt>Tamaño</dt>
                <dd>{sizeLabel(totalBytes)}</dd>
              </div>
              <div>
                <dt>Destino</dt>
                <dd>{folderName ?? 'Bandeja de entrada'}</dd>
              </div>
              <div>
                <dt>Organización</dt>
                <dd>
                  {mode === 'inbox' ? 'Pendiente de revisión' : 'Organizados'}
                </dd>
              </div>
            </dl>
            {items.length > 0 && (
              <div className="documents-wizard-progress">
                <span aria-live="polite">
                  Guardados {done} de {items.length}
                  {failed > 0 && `, ${failed} con error`}
                </span>
                {attempted && <OperationProgress operation={operation} />}
              </div>
            )}
            {cancelled && (
              <Feedback>
                Carga detenida. Puedes continuar con los archivos pendientes.
              </Feedback>
            )}
            {finished && (
              <Feedback error={failed > 0}>
                {failed > 0
                  ? `Se subieron ${done} de ${items.length} archivos. Revisa el motivo junto a cada archivo con error${retryable ? ' y pulsa Reintentar fallidos.' : '.'}`
                  : `Se subieron los ${done} archivos.`}
                {organize && batch && mode === 'inbox' && done > 0 && (
                  <Button type="button" onClick={() => organize(batch)}>
                    Abrir la bandeja de entrada
                  </Button>
                )}
              </Feedback>
            )}
          </aside>
        </div>
        <footer className="documents-wizard-actions">
          {busy ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                controller.current?.abort();
                setCancelled(true);
              }}
            >
              Detener carga
            </Button>
          ) : (
            <Button type="button" variant="secondary" onClick={close}>
              {finished ? 'Cerrar' : 'Cancelar'}
            </Button>
          )}
          <Button
            type="button"
            disabled={busy || !canSend || !items.some(sendable)}
            onClick={() => void send()}
          >
            {retryable && waiting === 0
              ? 'Reintentar fallidos'
              : cancelled
                ? 'Continuar la carga'
                : waiting > 0
                  ? `Subir ${waiting} ${waiting === 1 ? 'archivo' : 'archivos'}`
                  : 'Subir archivos'}
          </Button>
        </footer>
      </div>
    </Dialog>
  );
}

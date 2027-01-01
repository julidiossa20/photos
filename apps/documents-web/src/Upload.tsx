import type { DocumentFolder } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { CheckboxField } from '@photos/ui/CheckboxField';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { Icon } from '@photos/ui/Icon';
import { useEffect, useRef, useState } from 'react';
import { api, message } from './api';

import {
  type Checkpoint,
  fileKey,
  retrieve,
  store,
  type UploadMode,
} from './uploadCheckpoint';
type UploadItem = {
  file: File;
  id: string;
  state: 'waiting' | 'done' | 'failed';
  note?: string;
};
export function Upload({
  folders,
  selected,
  context,
  close,
  changed,
  organize,
}: {
  folders: DocumentFolder[];
  selected: string;
  context: string;
  close(): void;
  changed(): void;
  /** Opens the organizer filtered by the import that just finished. */
  organize?(batch: string): void;
}) {
  const [previous, setPrevious] = useState(() => retrieve(context));
  const [destination, setDestination] = useState(
    selected ||
      (folders.some((folder) => folder.id === previous?.destination)
        ? (previous?.destination ?? '')
        : ''),
  );
  const [items, setItems] = useState<UploadItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [preserve, setPreserve] = useState(previous?.preserve ?? true);
  const [mode, setMode] = useState<UploadMode>(previous?.mode ?? 'inbox');
  const [batch, setBatch] = useState<string>();
  const [current, setCurrent] = useState<string>();
  const [cancelled, setCancelled] = useState(false);
  const controller = useRef<AbortController>(null);
  useEffect(() => () => controller.current?.abort(), []);
  function add(files: FileList | null) {
    if (!files || busy) return;
    setItems((previous) => [
      ...previous,
      ...Array.from(files, (file) => ({
        file,
        id: crypto.randomUUID(),
        state: 'waiting' as const,
      })),
    ]);
  }
  async function send() {
    if (
      !destination ||
      controller.current ||
      !items.some((item) => item.state !== 'done')
    )
      return;
    const active = new AbortController();
    controller.current = active;
    setBusy(true);
    setCancelled(false);
    const resumed =
      previous?.destination === destination &&
      previous.preserve === preserve &&
      (previous.mode ?? 'inbox') === mode
        ? previous
        : undefined;
    const importBatch = batch ?? resumed?.batch ?? crypto.randomUUID();
    setBatch(importBatch);
    const first = items.find((item) => item.state !== 'done')?.file;
    const label =
      first?.webkitRelativePath.split('/')[0] ||
      `Importación del ${new Date().toLocaleDateString('es')}`;
    const checkpoint: Checkpoint = {
      context,
      destination,
      preserve,
      mode,
      batch: importBatch,
      ids: { ...resumed?.ids },
    };
    const order = new Map<string, number>();
    let remaining = items.filter(({ state }) => state !== 'done').length;
    try {
      for (const item of items) {
        if (active.signal.aborted) break;
        const keyBase = JSON.stringify([
          item.file.webkitRelativePath,
          item.file.name,
          item.file.size,
          item.file.lastModified,
        ]);
        const ordinal = order.get(keyBase) ?? 0;
        order.set(keyBase, ordinal + 1);
        if (item.state === 'done') continue;
        let id = item.id;
        if (context && crypto.subtle) {
          const key = await fileKey(item.file, ordinal);
          id = checkpoint.ids[key] ?? id;
          checkpoint.ids[key] = id;
          store(checkpoint);
        }
        const parameters = new URLSearchParams({
          folder: destination,
          mode,
          batch: importBatch,
          batchLabel: label.slice(0, 255),
        });
        setCurrent(item.file.webkitRelativePath || item.file.name);
        if (item.file.webkitRelativePath) {
          parameters.set('sourcePath', item.file.webkitRelativePath);
          if (preserve) parameters.set('preserveFolders', '1');
        }
        try {
          const result = await api.documents<{ pending: boolean }>(
            `/upload?${parameters}`,
            {
              method: 'POST',
              body: item.file,
              headers: {
                'Content-Type': 'application/octet-stream',
                'X-Photos-Filename': encodeURIComponent(item.file.name),
                'X-Photos-Upload-Id': id,
                'X-Photos-Size': String(item.file.size),
              },
            },
            active.signal,
            600_000,
          );
          setItems((previous) =>
            previous.map((entry) =>
              entry.id === item.id
                ? {
                    ...entry,
                    state: 'done',
                    note: result.pending
                      ? 'Pendiente de revisión'
                      : mode === 'inbox'
                        ? 'En la bandeja de entrada'
                        : 'Guardado',
                  }
                : entry,
            ),
          );
          changed();
          remaining--;
        } catch (error) {
          if (active.signal.aborted) break;
          setItems((previous) =>
            previous.map((entry) =>
              entry.id === item.id
                ? { ...entry, state: 'failed', note: message(error) }
                : entry,
            ),
          );
        }
      }
    } finally {
      if (remaining === 0) {
        store();
        setPrevious(undefined);
      } else if (context) setPrevious(checkpoint);
      setBusy(false);
      setCurrent(undefined);
      controller.current = null;
    }
  }
  const done = items.filter((item) => item.state === 'done').length;
  const failed = items.filter((item) => item.state === 'failed').length;
  return (
    <Dialog
      title="Subir documentos"
      onClose={() => {
        if (!busy) close();
      }}
      wide
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: The drop zone also provides keyboard-accessible file inputs. */}
      <div
        className="document-upload"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          add(event.dataTransfer.files);
        }}
      >
        <Icon name="upload" />
        <p>Arrastra archivos aquí o elige qué quieres subir.</p>
        <label>
          Archivos{' '}
          <input
            aria-label="Elegir archivos"
            type="file"
            multiple
            disabled={busy}
            onChange={(event) => {
              add(event.currentTarget.files);
              event.currentTarget.value = '';
            }}
          />
        </label>
        <label>
          Carpeta{' '}
          <input
            aria-label="Elegir carpeta para subir"
            type="file"
            {...{ webkitdirectory: '' }}
            disabled={busy}
            onChange={(event) => {
              add(event.currentTarget.files);
              event.currentTarget.value = '';
            }}
          />
        </label>
      </div>
      <div className="documents-form">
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
        <label>
          Carpeta de destino{' '}
          <select
            value={destination}
            disabled={busy || done > 0}
            onChange={(event) => setDestination(event.currentTarget.value)}
          >
            <option value="">Elige una carpeta</option>
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.name}
              </option>
            ))}
          </select>
        </label>
        {destination && (
          <p>
            Las cuentas con acceso a la carpeta pueden descargar los documentos
            publicados.
          </p>
        )}
        <fieldset className="documents-upload-mode" disabled={busy || done > 0}>
          <legend>Qué hacer con los documentos</legend>
          <label>
            <input
              type="radio"
              name="upload-mode"
              checked={mode === 'inbox'}
              onChange={() => setMode('inbox')}
            />
            <span>
              <strong>Bandeja de entrada</strong>
              <small>
                Quedan en la carpeta elegida y pendientes de organizar. Podrás
                revisarlos uno a uno desde Organizar.
              </small>
            </span>
          </label>
          <label>
            <input
              type="radio"
              name="upload-mode"
              checked={mode === 'folder'}
              onChange={() => setMode('folder')}
            />
            <span>
              <strong>Directamente a la carpeta</strong>
              <small>Se consideran organizados desde el principio.</small>
            </span>
          </label>
        </fieldset>
        <CheckboxField
          label="Conservar subcarpetas si puedo organizarlas"
          checked={preserve}
          disabled={busy || done > 0}
          onChange={(event) => setPreserve(event.currentTarget.checked)}
        />
        {items.length > 0 && (
          <>
            <label>
              Guardados {done} de {items.length}
              {failed > 0 && `, ${failed} con error`}
              {items.length - done - failed > 0 &&
                `, ${items.length - done - failed} pendientes`}
              <progress value={done} max={items.length} />
            </label>
            {current && (
              <p aria-live="polite">
                Enviando <strong>{current}</strong>
              </p>
            )}
            <ul className="documents-upload-results">
              {items.map((item) => (
                <li key={item.id} data-state={item.state}>
                  <strong>
                    {item.file.webkitRelativePath || item.file.name}
                  </strong>
                  <span>{item.note ?? 'Por enviar'}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {cancelled && (
          <Feedback>
            Carga detenida. Puedes continuar con los archivos pendientes.
          </Feedback>
        )}
        {!busy &&
          organize &&
          batch &&
          mode === 'inbox' &&
          done > 0 &&
          done === items.length && (
            <Feedback>
              Los documentos están en la bandeja de entrada.
              <Button type="button" onClick={() => organize(batch)}>
                Organizar esta importación
              </Button>
            </Feedback>
          )}
        <div className="documents-actions">
          <Button
            type="button"
            disabled={!destination || busy || done === items.length}
            onClick={() => void send()}
          >
            {items.some((item) => item.state === 'failed') || cancelled
              ? 'Reintentar pendientes'
              : 'Subir archivos'}
          </Button>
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
              Cerrar
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}

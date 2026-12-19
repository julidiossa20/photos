import type { DocumentFolder } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { Icon } from '@photos/ui/Icon';
import { useEffect, useRef, useState } from 'react';
import { api, message } from './api';

type UploadItem = {
  file: File;
  id: string;
  state: 'waiting' | 'done' | 'failed';
  note?: string;
};
type Checkpoint = {
  context: string;
  destination: string;
  preserve: boolean;
  ids: Record<string, string>;
};
const checkpointKey = 'photos-documents-upload';

function retrieve(context: string) {
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(checkpointKey) ?? 'null',
    ) as Checkpoint | null;
    return context &&
      saved?.context === context &&
      typeof saved.ids === 'object'
      ? saved
      : undefined;
  } catch {
    return undefined;
  }
}

function store(checkpoint?: Checkpoint) {
  try {
    if (checkpoint)
      sessionStorage.setItem(checkpointKey, JSON.stringify(checkpoint));
    else sessionStorage.removeItem(checkpointKey);
  } catch {
    /* The same open form can still retry without browser storage. */
  }
}

async function fileKey(file: File, ordinal: number) {
  const identifier = new TextEncoder().encode(
    JSON.stringify([
      file.name,
      file.webkitRelativePath,
      file.lastModified,
      file.size,
      ordinal,
    ]),
  );
  const digest = await crypto.subtle.digest('SHA-256', identifier);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export function Upload({
  folders,
  selected,
  context,
  close,
  changed,
}: {
  folders: DocumentFolder[];
  selected: string;
  context: string;
  close(): void;
  changed(): void;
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
      previous?.destination === destination && previous.preserve === preserve
        ? previous
        : undefined;
    const checkpoint: Checkpoint = {
      context,
      destination,
      preserve,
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
        const parameters = new URLSearchParams({ folder: destination });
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
          );
          setItems((previous) =>
            previous.map((entry) =>
              entry.id === item.id
                ? {
                    ...entry,
                    state: 'done',
                    note: result.pending ? 'Pendiente de revisión' : 'Guardado',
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
      controller.current = null;
    }
  }
  const done = items.filter((item) => item.state === 'done').length;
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
        <label className="documents-check">
          <input
            type="checkbox"
            checked={preserve}
            disabled={busy || done > 0}
            onChange={(event) => setPreserve(event.currentTarget.checked)}
          />{' '}
          Conservar subcarpetas si puedo organizarlas
        </label>
        {items.length > 0 && (
          <>
            <label>
              Guardados {done} de {items.length}
              <progress value={done} max={items.length} />
            </label>
            <ul className="documents-upload-results">
              {items.map((item) => (
                <li key={item.id}>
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

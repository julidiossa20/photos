import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../../../hooks/useSession';
import {
  android,
  api,
  canManageLibrary,
  errorMessage,
} from '../../../services/api';
import {
  clearPendingUploads,
  readPendingUploads,
  savePendingUploads,
} from '../../../services/pending-uploads';
import {
  OperationProgress,
  useTransferRate,
} from '@photos/ui/OperationProgress';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './LibraryUpload.module.css';
import { isFolderOriginal } from './takeoutFolderForm';

type UploadItem = {
  file: File;
  id: string;
  state: 'pending' | 'done' | 'failed';
  error?: string;
};

export function LibraryUpload({ onImported }: { onImported?: () => void }) {
  const { session } = useSession();
  if (session.state !== 'authenticated') return null;
  return (
    <UploadQueue
      key={session.user.id}
      owner={session.user.id}
      onImported={onImported}
    />
  );
}

function UploadQueue({
  owner,
  onImported,
}: {
  owner: string;
  onImported?: () => void;
}) {
  const offlineQueue = android;
  const manage = canManageLibrary();
  const [folders, setFolders] = useState<{ id: string; name: string }[]>([]);
  const [files, setFiles] = useState<UploadItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [restoring, setRestoring] = useState(offlineQueue);
  const [keep, setKeep] = useState(false);
  const [queueError, setQueueError] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  const [current, setCurrent] = useState('');
  const [currentBytes, setCurrentBytes] = useState(0);
  const [waitingTurn, setWaitingTurn] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number>();
  const saved = useRef(new Set<string>());
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (manage) return;
    const active = new AbortController();
    void api.listOrganization({ kind: 'folder' }, active.signal).then(
      ({ items }) => {
        if (!active.signal.aborted) setFolders(items);
      },
      (failure) => {
        if (!active.signal.aborted) setQueueError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, [manage]);
  useEffect(() => {
    if (!offlineQueue) return;
    let active = true;
    void readPendingUploads(owner)
      .then((items) => {
        if (!active) return;
        saved.current = new Set(items.map(({ id }) => id));
        setFiles(items.map((item) => ({ ...item, state: 'pending' })));
        setKeep(items.length > 0);
      })
      .catch(() => {
        if (active) setQueueError('No se pudieron leer las cargas pendientes.');
      })
      .finally(() => {
        if (active) setRestoring(false);
      });
    return () => {
      active = false;
    };
  }, [owner]);
  useEffect(() => {
    if (!uploading || android) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [uploading]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  async function discard() {
    setRestoring(true);
    setQueueError('');
    try {
      await clearPendingUploads(owner, [...saved.current]);
      saved.current.clear();
      setFiles([]);
    } catch {
      setQueueError('No se pudieron quitar las cargas pendientes.');
    } finally {
      setRestoring(false);
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const suggested = new FormData(event.currentTarget)
      .getAll('folder')
      .map(String);
    const request = new AbortController();
    pending.current = request;
    setUploading(true);
    setQueueError('');
    let imported = false;
    try {
      const waiting = files.filter(
        ({ state, id }) => state !== 'done' && !saved.current.has(id),
      );
      if (offlineQueue && keep && waiting.length) {
        try {
          await savePendingUploads(owner, waiting);
          for (const { id } of waiting) saved.current.add(id);
        } catch {
          setQueueError(
            'No se pudo conservar la selección. La cola admite hasta 200 archivos y 256 MiB.',
          );
        }
      }
      if (!navigator.onLine) return;
      for (const item of files) {
        if (request.signal.aborted || !navigator.onLine) break;
        if (item.state === 'done') continue;
        setCurrent(item.file.name);
        setCurrentBytes(0);
        try {
          await api.uploadFile(
            item.file,
            item.id,
            request.signal,
            suggested,
            android
              ? undefined
              : (loaded, _total, queued) => {
                  setWaitingTurn(queued === true);
                  setCurrentBytes(loaded);
                  setUpdatedAt(Date.now());
                },
          );
          imported = true;
          if (saved.current.has(item.id)) {
            try {
              await clearPendingUploads(owner, [item.id]);
              saved.current.delete(item.id);
            } catch {
              setQueueError(
                'La carga se completó. No se pudo actualizar su estado en este dispositivo.',
              );
            }
          }
          if (!request.signal.aborted)
            setFiles((items) =>
              items.map((entry) =>
                entry.id === item.id
                  ? { ...entry, state: 'done', error: undefined }
                  : entry,
              ),
            );
        } catch (error) {
          if (!request.signal.aborted)
            setFiles((items) =>
              items.map((entry) =>
                entry.id === item.id
                  ? { ...entry, state: 'failed', error: errorMessage(error) }
                  : entry,
              ),
            );
        }
      }
    } finally {
      pending.current = null;
      setCurrent('');
      setCurrentBytes(0);
      setWaitingTurn(false);
      setUploading(false);
      if (imported) onImported?.();
    }
  }

  const done = files.filter((item) => item.state === 'done').length;
  const failed = files.filter((item) => item.state === 'failed').length;
  const totalBytes = files.reduce((sum, item) => sum + item.file.size, 0);
  const transferred =
    files.reduce(
      (sum, item) => sum + (item.state === 'done' ? item.file.size : 0),
      0,
    ) + (uploading ? currentBytes : 0);
  const rate = useTransferRate(uploading ? transferred : undefined);
  return (
    <Panel className={styles.panel}>
      <form className={styles.form} onSubmit={(event) => void upload(event)}>
        <h2>Subir archivos</h2>
        {!manage && (
          <p>
            La administración revisará tus aportaciones antes de publicarlas.
          </p>
        )}
        {!manage && folders.length > 0 && (
          <fieldset disabled={uploading}>
            <legend>Sugerir carpetas de destino (opcional)</legend>
            {folders.map(({ id, name }) => (
              <div key={id}>
                <label>
                  <input type="checkbox" name="folder" value={id} /> {name}
                </label>
              </div>
            ))}
          </fieldset>
        )}
        {manage ? (
          <p>
            Para conservar las fechas y los JSON de una exportación completa,
            usa <Link to="/library/manage">Importar desde Google Fotos</Link>.
          </p>
        ) : (
          <>
            <label htmlFor="family-folder">
              Seleccionar una carpeta o Google Takeout descomprimido
            </label>
            <input
              id="family-folder"
              type="file"
              webkitdirectory=""
              multiple
              disabled={uploading || restoring}
              onChange={(event) => {
                const chosen = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = '';
                const originals = chosen.filter((file) =>
                  isFolderOriginal(file.name),
                );
                if (!originals.length) {
                  setQueueError(
                    'Selecciona una carpeta con archivos JPEG, PNG o MP4.',
                  );
                  return;
                }
                setQueueError('');
                setFiles(
                  originals.map((file) => ({
                    file,
                    id: crypto.randomUUID(),
                    state: 'pending',
                  })),
                );
              }}
            />
            <p>
              Se enviarán las fotos y los vídeos a revisión. Los archivos JSON y
              otros formatos se omiten.
            </p>
          </>
        )}
        <label htmlFor="library-files">Fotos y vídeos JPEG, PNG o MP4</label>
        <input
          id="library-files"
          type="file"
          multiple
          accept="image/jpeg,image/png,video/mp4"
          disabled={uploading || restoring}
          onChange={(event) => {
            const selected: UploadItem[] = Array.from(
              event.currentTarget.files ?? [],
              (file) => ({
                file,
                id: crypto.randomUUID(),
                state: 'pending',
              }),
            );
            setFiles((items) =>
              android
                ? [
                    ...items.filter((item) => item.state !== 'done'),
                    ...selected,
                  ]
                : selected,
            );
            event.currentTarget.value = '';
          }}
        />
        {offlineQueue && (
          <label>
            <input
              type="checkbox"
              checked={keep}
              disabled={uploading || restoring}
              onChange={(event) => setKeep(event.currentTarget.checked)}
            />
            Conservar las cargas pendientes en este dispositivo
          </label>
        )}
        {queueError && <Feedback error>{queueError}</Feedback>}
        {!online && (
          <Feedback>
            Sin conexión. Puedes continuar cuando vuelva la red.
          </Feedback>
        )}
        {files.length > 0 && (
          <>
            <OperationProgress
              operation={{
                id: 'library-upload',
                name:
                  files.length === 1
                    ? (files[0]?.file.name ?? 'Subida')
                    : `Subida de ${files.length} archivos`,
                icon: 'upload',
                status: uploading
                  ? waitingTurn
                    ? 'queued'
                    : 'running'
                  : done === files.length
                    ? 'completed'
                    : failed > 0
                      ? 'failed'
                      : 'queued',
                detail:
                  uploading && current
                    ? waitingTurn
                      ? `Hay otras cargas en curso; ${current} empezará en cuanto haya turno`
                      : `Subiendo ${current}`
                    : `${done} completados · ${files.length - done - failed} pendientes${failed > 0 ? ` · ${failed} con error` : ''}`,
                completedItems: done,
                totalItems: files.length,
                transferredBytes: android ? undefined : transferred,
                totalBytes: android ? undefined : totalBytes,
                bytesPerSecond: rate,
                updatedAt,
              }}
            />
            {uploading && !android && (
              <p className={styles.summary}>
                Mantén esta página abierta. Si la cierras o la recargas, la
                subida se detiene: los archivos completados se conservan y
                podrás reintentar los pendientes.
              </p>
            )}
            {!uploading && failed > 0 && (
              <p>
                Los archivos completados se conservan. Pulsa{' '}
                <strong>Reintentar pendientes</strong> para continuar solo con
                los que faltan.
              </p>
            )}
            {files.some((item) => item.error) && (
              <Feedback error>
                <ul className={styles.errors}>
                  {files
                    .filter((item) => item.error)
                    .map((item) => (
                      <li key={item.id}>
                        {item.file.name} · {item.error}
                      </li>
                    ))}
                </ul>
              </Feedback>
            )}
          </>
        )}
        <div className={styles.actions}>
          <Button
            type="submit"
            disabled={
              uploading ||
              restoring ||
              done === files.length ||
              (!online && !(android && keep))
            }
          >
            {uploading
              ? 'Subiendo…'
              : !online
                ? 'Guardar para más tarde'
                : files.some(
                      (item) =>
                        item.state === 'failed' || saved.current.has(item.id),
                    )
                  ? 'Reintentar pendientes'
                  : 'Subir archivos'}
          </Button>
          {offlineQueue && files.length > 0 && !uploading && (
            <Button
              type="button"
              variant="secondary"
              disabled={restoring}
              onClick={() => void discard()}
            >
              Quitar selección y pendientes
            </Button>
          )}
          {uploading && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => pending.current?.abort()}
            >
              Cancelar
            </Button>
          )}
        </div>
      </form>
    </Panel>
  );
}

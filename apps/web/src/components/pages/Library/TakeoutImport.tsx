import type { TakeoutInbox, TakeoutPreview } from '@photos/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './LibraryUpload.module.css';
import { TakeoutFolderPicker } from './TakeoutFolderPicker';

export function TakeoutImport({ onImported }: { onImported: () => void }) {
  const [inbox, setInbox] = useState<TakeoutInbox>();
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<TakeoutPreview>();
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const running = inbox?.active?.status === 'running';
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
    if (!running) return;
    const request = new AbortController();
    const timer = window.setInterval(
      () => void readInbox(request.signal),
      3000,
    );
    return () => {
      window.clearInterval(timer);
      request.abort();
    };
  }, [readInbox, running]);
  useEffect(() => {
    if (
      inbox?.active?.status === 'finished' ||
      inbox?.active?.status === 'failed'
    )
      onImported();
  }, [inbox?.active?.status, onImported]);

  async function submit(action: 'preview' | 'start') {
    setBusy(true);
    setError('');
    try {
      if (action === 'preview') setPreview(await api.previewTakeout(selected));
      else {
        await api.startTakeout(selected);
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

  return (
    <Panel className={styles.panel}>
      <h2>Importar desde Google Fotos</h2>
      <p>
        Elige la carpeta completa para conservar las fechas, los JSON y las
        agrupaciones de Google Fotos.
      </p>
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
      {inbox?.active && (
        <Feedback>
          {running
            ? 'Importando'
            : inbox.active.status === 'finished'
              ? 'Importación completa'
              : 'Importación con archivos pendientes'}
          {inbox.active.total > 0 &&
            ` · ${inbox.active.completed} de ${inbox.active.total} guardados`}
          {inbox.active.status === 'failed' &&
            '. Revisa que la carpeta conserve la estructura original y vuelve a intentarlo.'}
        </Feedback>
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
            </Feedback>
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

import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './LibraryUpload.module.css';

type UploadItem = {
  file: File;
  id: string;
  state: 'pending' | 'done' | 'failed';
  error?: string;
};

export function LibraryUpload({ onImported }: { onImported?: () => void }) {
  const [files, setFiles] = useState<UploadItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setUploading(true);
    let imported = false;
    try {
      for (const item of files) {
        if (request.signal.aborted) break;
        if (item.state === 'done') continue;
        try {
          await api.uploadFile(item.file, item.id, request.signal);
          imported = true;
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
      setUploading(false);
      if (imported) onImported?.();
    }
  }

  const done = files.filter((item) => item.state === 'done').length;
  return (
    <Panel className={styles.panel}>
      <form className={styles.form} onSubmit={(event) => void upload(event)}>
        <h2>Subir archivos</h2>
        <label htmlFor="library-files">Fotos y vídeos JPEG, PNG o MP4</label>
        <input
          id="library-files"
          type="file"
          multiple
          accept="image/jpeg,image/png,video/mp4"
          disabled={uploading}
          onChange={(event) =>
            setFiles(
              Array.from(event.currentTarget.files ?? [], (file) => ({
                file,
                id: crypto.randomUUID(),
                state: 'pending',
              })),
            )
          }
        />
        {files.length > 0 && (
          <>
            <label htmlFor="upload-progress">
              {done} de {files.length} archivos guardados
            </label>
            <progress id="upload-progress" value={done} max={files.length} />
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
          <Button type="submit" disabled={uploading || done === files.length}>
            {uploading ? 'Subiendo…' : 'Subir archivos'}
          </Button>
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

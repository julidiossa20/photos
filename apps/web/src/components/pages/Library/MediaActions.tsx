import type { MediaItem, MediaUpdate } from '@photos/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './MediaViewer.module.css';
import { MetadataEditor } from './MetadataEditor';

export function MediaActions({
  item,
  onChange,
}: {
  item: MediaItem;
  onChange(item: MediaItem): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const navigate = useNavigate();

  async function change(changes: MediaUpdate) {
    setBusy(true);
    setError('');
    try {
      onChange(await api.editMedia(item.id, changes));
      setEditing(false);
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  async function retry() {
    setBusy(true);
    setError('');
    try {
      await api.retryMedia(item.id);
      onChange({ ...item, processingStatus: 'pending' });
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await api.removeMediaFromCatalog(item.id);
      navigate('/library');
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <h2>Administrar archivo</h2>
      <div className={styles.controls}>
        {item.trashedAt ? (
          <>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void change({ trashed: false })}
            >
              Restaurar
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              aria-expanded={confirming}
              onClick={() => setConfirming(!confirming)}
            >
              Eliminar registro
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void change({ favorite: !item.favorite })}
            >
              {item.favorite ? 'Quitar de favoritos' : 'Marcar favorito'}
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void change({ archived: !item.archived })}
            >
              {item.archived ? 'Desarchivar' : 'Archivar'}
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void change({ trashed: true })}
            >
              Mover a la papelera
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              aria-expanded={editing}
              onClick={() => setEditing(!editing)}
            >
              Editar información
            </Button>
          </>
        )}
        {item.processingStatus === 'failed' && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void retry()}
          >
            Reintentar vista previa
          </Button>
        )}
      </div>
      {confirming && item.trashedAt && (
        <div className={styles.edit}>
          <Feedback>
            Se quitará de la biblioteca definitivamente. Los bytes se
            conservarán en el volumen privado.
          </Feedback>
          <div className={styles.controls}>
            <Button type="button" disabled={busy} onClick={() => void remove()}>
              Confirmar eliminación del registro
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}
      {editing && (
        <MetadataEditor
          item={item}
          busy={busy}
          onCancel={() => setEditing(false)}
          onSubmit={({ changes }) => void change(changes)}
        />
      )}
      {error && <Feedback error>{error}</Feedback>}
    </Panel>
  );
}

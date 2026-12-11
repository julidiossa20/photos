import { ApiError } from '@photos/api-client';
import type { MediaItem, MediaTag, MediaUpdate } from '@photos/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage, selectedFamilyRole } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import { FamilyAccessControl } from './FamilyAccessControl';
import styles from './MediaViewer.module.css';
import { MetadataEditor } from './MetadataEditor';
import {
  rememberDestinations,
  useDestinationAccount,
} from './recentDestinations';

export function MediaActions({
  item,
  onChange,
}: {
  item: MediaItem;
  onChange(item: MediaItem): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<MediaItem>();
  const [conflict, setConflict] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const navigate = useNavigate();
  const account = useDestinationAccount();
  const role = selectedFamilyRole();

  async function change(changes: MediaUpdate, tags: MediaTag[] = []) {
    setBusy(true);
    setConflict(false);
    setError('');
    try {
      onChange(await api.editMedia(item.id, changes));
      rememberDestinations(account, 'tags', tags);
      setEditing(undefined);
    } catch (problem) {
      setConflict(
        problem instanceof ApiError &&
          ['METADATA_CONFLICT', 'TAG_CHANGED', 'TAG_NOT_FOUND'].includes(
            problem.code,
          ),
      );
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  async function reload() {
    setBusy(true);
    try {
      onChange(await api.getMedia(item.id));
      setEditing(undefined);
      setConflict(false);
      setError('');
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

  if (role === 'reader')
    return (
      <Panel>
        <p>Tu cuenta tiene permiso de consulta y descarga.</p>
      </Panel>
    );
  return (
    <Panel>
      <h2>Administrar archivo</h2>
      <FamilyAccessControl kind="photos" id={item.id} />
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
            {role !== 'collaborator' && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void change({ trashed: true })}
              >
                Mover a la papelera
              </Button>
            )}
            <Button
              variant="secondary"
              disabled={busy}
              aria-expanded={Boolean(editing)}
              onClick={() => {
                setConflict(false);
                setError('');
                setEditing(editing ? undefined : item);
              }}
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
          item={editing}
          busy={busy}
          blocked={conflict}
          onCancel={() => {
            setEditing(undefined);
            setError('');
            setConflict(false);
          }}
          onSubmit={({ changes, usedTags }) =>
            void change({ ...changes, revision: editing.revision }, usedTags)
          }
        />
      )}
      {error && <Feedback error>{error}</Feedback>}
      {conflict && (
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => void reload()}
        >
          Descartar borrador y cargar versión actual
        </Button>
      )}
    </Panel>
  );
}

import { ApiError } from '@photos/api-client';
import type { MediaItem, MediaTag, MediaUpdate } from '@photos/shared';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, canManageLibrary, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './MediaViewer.module.css';
import {
  rememberDestinations,
  useDestinationAccount,
} from './recentDestinations';
import { ShareFamilySelection } from './ShareFamilySelection';
import { SingleMetadataEditor } from './SingleMetadataEditor';

export function MediaActions({
  item,
  onChange,
}: {
  item: MediaItem;
  onChange(item: MediaItem): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<
    MediaItem & { tags: MediaTag[]; albums: { id: string; name: string }[] }
  >();
  const [conflict, setConflict] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const navigate = useNavigate();
  const account = useDestinationAccount();
  const manage = canManageLibrary();

  useEffect(() => {
    if (!loading) return;
    const controller = new AbortController();
    const signal = controller.signal;
    void Promise.all([
      api.getMedia(item.id, signal),
      api.editingTags(item.id, signal),
      api.mediaAlbumDetails(item.id, signal),
    ])
      .then(([fresh, organization, albums]) => {
        if (!signal.aborted)
          setEditing({
            ...fresh,
            tags: organization.tags.map((tag) => ({ ...tag, count: 0 })),
            albums,
          });
      })
      .catch((reason) => {
        if (!signal.aborted) setError(errorMessage(reason));
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [loading, item.id]);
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

  async function requestRemoval() {
    setBusy(true);
    setError('');
    try {
      await api.requestRemoval(item.id);
      navigate('/library/family', { replace: true });
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  if (!manage)
    return (
      <Panel>
        <h2>Solicitar eliminación</h2>
        <p>
          La fotografía quedará oculta para ti mientras la administración revisa
          la solicitud.
        </p>
        {error && <Feedback error>{error}</Feedback>}
        {confirming ? (
          <Button
            type="button"
            disabled={busy}
            onClick={() => void requestRemoval()}
          >
            Confirmar solicitud
          </Button>
        ) : (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setConfirming(true)}
          >
            Solicitar eliminación
          </Button>
        )}
      </Panel>
    );
  return (
    <Panel>
      <h2>Administrar archivo</h2>
      {!item.trashedAt && <ShareFamilySelection ids={[item.id]} />}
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
              aria-expanded={Boolean(editing)}
              onClick={() => {
                setConflict(false);
                setError('');
                if (editing) setEditing(undefined);
                else setLoading(true);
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
      {loading && <p role="status">Cargando datos actuales…</p>}
      {editing && editing.id === item.id && (
        <SingleMetadataEditor
          key={editing.id}
          item={editing}
          currentTags={editing.tags}
          albums={editing.albums}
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

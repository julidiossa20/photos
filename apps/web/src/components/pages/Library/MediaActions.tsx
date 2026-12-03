import {
  type MediaItem,
  type MediaUpdate,
  mediaUpdateSchema,
} from '@photos/shared';
import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './MediaViewer.module.css';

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

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = String(form.get('title') ?? '').trim();
    const description = String(form.get('description') ?? '').trim();
    const date = String(form.get('date') ?? '');
    const latitude = String(form.get('latitude') ?? '');
    const longitude = String(form.get('longitude') ?? '');
    if (Boolean(latitude) !== Boolean(longitude)) {
      setError('Introduce latitud y longitud juntas.');
      return;
    }
    const data = mediaUpdateSchema.safeParse({
      title: title || null,
      description: description || null,
      ...(date ? { capturedAt: new Date(date).toISOString() } : {}),
      ...(latitude && longitude
        ? {
            location: {
              latitude: Number(latitude),
              longitude: Number(longitude),
              altitude: null,
            },
          }
        : {}),
    });
    if (data.success) void change(data.data);
    else setError('Revisa la fecha y los datos del formulario.');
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
        <form className={styles.edit} onSubmit={submit}>
          <label>
            Título
            <input
              name="title"
              defaultValue={item.title ?? ''}
              maxLength={255}
            />
          </label>
          <label>
            Descripción
            <textarea
              name="description"
              rows={3}
              defaultValue={item.description ?? ''}
              maxLength={2048}
            />
          </label>
          <label>
            Nueva fecha de captura
            <input name="date" type="datetime-local" />
          </label>
          <label>
            Nueva latitud
            <input
              name="latitude"
              type="number"
              step="any"
              min={-90}
              max={90}
            />
          </label>
          <label>
            Nueva longitud
            <input
              name="longitude"
              type="number"
              step="any"
              min={-180}
              max={180}
            />
          </label>
          <div className={styles.controls}>
            <Button type="submit" disabled={busy}>
              Guardar cambios
            </Button>
            {item.hasLocation && (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => void change({ location: null })}
              >
                Quitar ubicación
              </Button>
            )}
          </div>
        </form>
      )}
      {error && <Feedback error>{error}</Feedback>}
    </Panel>
  );
}

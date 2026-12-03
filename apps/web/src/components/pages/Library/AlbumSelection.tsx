import type { Album } from '@photos/shared';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import styles from './LibraryPage.module.css';

export function AlbumSelection({
  ids,
  onAdded,
  mediaId,
}: {
  ids: string[];
  onAdded?(): void;
  mediaId?: string;
}) {
  const [albums, setAlbums] = useState<Album[]>();
  const [memberships, setMemberships] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const destination = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const choices = albums?.filter(({ id }) => !memberships.includes(id)) ?? [];
  useEffect(() => {
    const request = new AbortController();
    void Promise.all([
      api.listAlbums(request.signal),
      mediaId ? api.mediaAlbums(mediaId, request.signal) : Promise.resolve([]),
    ])
      .then(([result, included]) => {
        if (!request.signal.aborted) {
          setAlbums(result);
          setMemberships(included);
        }
      })
      .catch((failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      });
    return () => request.abort();
  }, [mediaId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const id = String(new FormData(form).get('album') ?? '');
    if (!id) return;
    setBusy(true);
    setError('');
    setNote('');
    try {
      await api.changeAlbumItems(id, 'add', ids);
      if (mediaId) {
        setMemberships((current) => [...current, id]);
        form.reset();
        setNote('Añadido al álbum.');
      }
      onAdded?.();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error && <Feedback error>{error}</Feedback>}
      {note && <Feedback>{note}</Feedback>}
      {!albums && !error && <Feedback>Cargando álbumes…</Feedback>}
      {mediaId && albums && memberships.length > 0 && (
        <ul>
          {albums
            .filter(({ id }) => memberships.includes(id))
            .map(({ id, name }) => (
              <li key={id}>
                <Link to={`/library?album=${id}`}>{name}</Link>
              </li>
            ))}
        </ul>
      )}
      {albums?.length === 0 && (
        <ButtonLink to="/library/albums" variant="secondary">
          Crear un álbum
        </ButtonLink>
      )}
      {choices.length > 0 && (
        <form
          className={styles.toolbar}
          onSubmit={(event) => void submit(event)}
        >
          <label htmlFor={destination}>Álbum de destino</label>
          <select
            id={destination}
            name="album"
            required
            defaultValue=""
            disabled={busy}
          >
            <option value="" disabled>
              Seleccionar
            </option>
            {choices.map((item) => (
              <option value={item.id} key={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <Button type="submit" disabled={busy}>
            {busy
              ? 'Añadiendo…'
              : mediaId
                ? 'Añadir al álbum'
                : 'Añadir selección'}
          </Button>
        </form>
      )}
    </>
  );
}

import type { Album } from '@photos/shared';
import { type FormEvent, useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import styles from './LibraryPage.module.css';

export function AlbumSelection({
  ids,
  onAdded,
}: {
  ids: string[];
  onAdded(): void;
}) {
  const [albums, setAlbums] = useState<Album[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    void api
      .listAlbums(request.signal)
      .then((result) => {
        if (!request.signal.aborted) setAlbums(result);
      })
      .catch((failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      });
    return () => request.abort();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = String(new FormData(event.currentTarget).get('album') ?? '');
    if (!id) return;
    setBusy(true);
    setError('');
    try {
      await api.changeAlbumItems(id, 'add', ids);
      onAdded();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error && <Feedback error>{error}</Feedback>}
      {albums?.length === 0 && (
        <ButtonLink to="/library/albums" variant="secondary">
          Crear un álbum
        </ButtonLink>
      )}
      {albums && albums.length > 0 && (
        <form
          className={styles.toolbar}
          onSubmit={(event) => void submit(event)}
        >
          <label htmlFor="album-destination">Álbum de destino</label>
          <select
            id="album-destination"
            name="album"
            required
            defaultValue=""
            disabled={busy}
          >
            <option value="" disabled>
              Seleccionar
            </option>
            {albums.map((item) => (
              <option value={item.id} key={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <Button type="submit" disabled={busy}>
            {busy ? 'Añadiendo…' : 'Añadir selección'}
          </Button>
        </form>
      )}
    </>
  );
}

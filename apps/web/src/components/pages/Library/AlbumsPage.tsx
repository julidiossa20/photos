import type { Album, AlbumInput, AlbumOrigin } from '@photos/shared';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import styles from './LibraryPage.module.css';
import { MediaImage } from './MediaImage';

export function AlbumsPage() {
  const [albums, setAlbums] = useState<Album[]>();
  const [origins, setOrigins] = useState<AlbumOrigin[]>([]);
  const [editing, setEditing] = useState<Album>();
  const [remove, setRemove] = useState<string>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const request = new AbortController();
    void Promise.all([
      api.listAlbums(request.signal),
      api.listAlbumOrigins(request.signal),
    ])
      .then(([value, groups]) => {
        if (!request.signal.aborted) {
          setAlbums(value);
          setOrigins(groups);
        }
      })
      .catch((failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      });
    return () => request.abort();
  }, []);

  function remember(album: Album) {
    setAlbums((previous) =>
      [...(previous ?? []).filter((item) => item.id !== album.id), album].sort(
        (left, right) => left.name.localeCompare(right.name),
      ),
    );
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const data: AlbumInput = {
      name: String(fields.get('name') ?? '').trim(),
      description: String(fields.get('description') ?? '').trim() || null,
    };
    if (!data.name) return;
    setBusy(true);
    setError('');
    try {
      const saved = editing
        ? await api.updateAlbum(editing.id, data)
        : await api.createAlbum(data);
      remember(saved);
      setEditing(undefined);
      form.current?.reset();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function addOrigin(origin: AlbumOrigin) {
    setBusy(true);
    setError('');
    try {
      remember(await api.createAlbumFromOrigin(origin));
      setOrigins((previous) =>
        previous.filter(
          (item) =>
            item.jobId !== origin.jobId || item.folder !== origin.folder,
        ),
      );
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function removeAlbum(id: string) {
    setBusy(true);
    setError('');
    try {
      await api.removeAlbum(id);
      setAlbums((previous) => previous?.filter((item) => item.id !== id));
      setRemove(undefined);
      if (editing?.id === id) setEditing(undefined);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading
        title="Álbumes"
        actions={
          <ButtonLink to="/library" variant="secondary">
            Volver a la biblioteca
          </ButtonLink>
        }
      />
      {error && <Feedback error>{error}</Feedback>}
      {!albums && !error && <Feedback>Cargando álbumes…</Feedback>}
      <Panel>
        <form
          ref={form}
          key={editing?.id ?? 'new'}
          className={styles.albumForm}
          onSubmit={(event) => void save(event)}
        >
          <label>
            Nombre del álbum
            <input
              name="name"
              required
              maxLength={120}
              defaultValue={editing?.name}
            />
          </label>
          <label>
            Descripción
            <textarea
              name="description"
              rows={2}
              maxLength={2048}
              defaultValue={editing?.description ?? ''}
            />
          </label>
          <div className={styles.actions}>
            <Button type="submit" disabled={busy}>
              {editing ? 'Guardar álbum' : 'Crear álbum'}
            </Button>
            {editing && (
              <Button
                variant="secondary"
                type="button"
                disabled={busy}
                onClick={() => setEditing(undefined)}
              >
                Cancelar edición
              </Button>
            )}
          </div>
        </form>
      </Panel>
      {origins.length > 0 && (
        <section className={styles.group}>
          <h2>Agrupaciones de Takeout</h2>
          <ul>
            {origins.map((origin) => (
              <li key={`${origin.jobId}:${origin.folder}`}>
                {origin.folder} · {origin.count} archivos{' '}
                <Button
                  type="button"
                  variant="subtle"
                  disabled={busy}
                  onClick={() => void addOrigin(origin)}
                >
                  Crear álbum de esta agrupación
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className={`${styles.group} ${styles.grid}`}>
        {albums?.map((album) => (
          <div className={styles.card} key={album.id}>
            <div className={styles.frame} aria-hidden="true">
              {album.coverId ? (
                <MediaImage id={album.coverId} kind="thumbnail" alt="" lazy />
              ) : (
                <span>{album.count} archivos</span>
              )}
            </div>
            <div className={styles.caption}>
              <ButtonLink to={`/library?album=${album.id}`} variant="subtle">
                {album.name}
              </ButtonLink>
              <ButtonLink
                to={`/library?album=${album.id}&add=1`}
                variant="subtle"
              >
                Añadir fotos y vídeos
              </ButtonLink>
              <Button
                variant="subtle"
                disabled={busy}
                type="button"
                onClick={() => setEditing(album)}
              >
                Editar
              </Button>
              {remove === album.id ? (
                <>
                  <Feedback>
                    Se quitará el álbum. Las fotos y los vídeos quedarán en la
                    biblioteca.
                  </Feedback>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    type="button"
                    onClick={() => void removeAlbum(album.id)}
                  >
                    Confirmar eliminación
                  </Button>
                  <Button
                    variant="subtle"
                    disabled={busy}
                    type="button"
                    onClick={() => setRemove(undefined)}
                  >
                    Cancelar
                  </Button>
                </>
              ) : (
                <Button
                  variant="subtle"
                  disabled={busy}
                  type="button"
                  onClick={() => setRemove(album.id)}
                >
                  Eliminar álbum
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

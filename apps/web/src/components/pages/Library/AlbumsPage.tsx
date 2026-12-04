import type { Album, AlbumInput, AlbumOrigin } from '@photos/shared';
import { type FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import { Icon } from '../../core/Icon';
import { PageHeading } from '../../core/PageHeading';
import albumStyles from './AlbumsPage.module.css';
import styles from './LibraryPage.module.css';
import { MediaImage } from './MediaImage';

export function AlbumsPage() {
  const [albums, setAlbums] = useState<Album[]>();
  const [origins, setOrigins] = useState<AlbumOrigin[]>([]);
  const [editing, setEditing] = useState<Album>();
  const [formOpen, setFormOpen] = useState(false);
  const [remove, setRemove] = useState<string>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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
      setFormOpen(false);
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
          <Button
            type="button"
            onClick={() => {
              setEditing(undefined);
              setError('');
              setFormOpen(true);
            }}
          >
            <Icon name="plus" /> Crear álbum
          </Button>
        }
      />
      {error && !formOpen && !remove && <Feedback error>{error}</Feedback>}
      {!albums && !error && (
        <div role="status" className={albumStyles.cards}>
          <span className="sr-only">Cargando álbumes…</span>
          {[1, 2, 3, 4].map((item) => (
            <div key={item} className={albumStyles.cover} aria-hidden="true" />
          ))}
        </div>
      )}
      {formOpen && (
        <Dialog
          title={editing ? 'Editar álbum' : 'Crear álbum'}
          onClose={() => setFormOpen(false)}
        >
          <form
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
            {error && <Feedback error>{error}</Feedback>}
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
              <Button
                variant="secondary"
                type="button"
                disabled={busy}
                onClick={() => setFormOpen(false)}
              >
                Cancelar
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      {remove && (
        <Dialog title="Eliminar álbum" onClose={() => setRemove(undefined)}>
          <p>
            Se quitará el álbum. Las fotos y los vídeos quedarán en la
            biblioteca.
          </p>
          {error && <Feedback error>{error}</Feedback>}
          <div className={styles.actions}>
            <Button
              variant="secondary"
              type="button"
              disabled={busy}
              onClick={() => setRemove(undefined)}
            >
              Cancelar
            </Button>
            <Button
              variant="danger"
              type="button"
              disabled={busy}
              onClick={() => void removeAlbum(remove)}
            >
              Eliminar álbum
            </Button>
          </div>
        </Dialog>
      )}
      {albums?.length === 0 && (
        <section className={styles.empty}>
          <Icon name="albums" />
          <h2>Todavía no tienes álbumes</h2>
          <p>Organiza tus recuerdos creando tu primer álbum.</p>
          <Button
            type="button"
            onClick={() => {
              setEditing(undefined);
              setFormOpen(true);
            }}
          >
            Crear álbum
          </Button>
        </section>
      )}
      <div className={albumStyles.cards}>
        {albums?.map((album) => (
          <article key={album.id} className={albumStyles.album}>
            <Link
              className={albumStyles.albumLink}
              to={`/library?album=${album.id}`}
              aria-label={album.name}
            >
              <div className={albumStyles.cover} aria-hidden="true">
                {album.coverId ? (
                  <MediaImage id={album.coverId} kind="thumbnail" alt="" lazy />
                ) : (
                  <Icon name="albums" />
                )}
              </div>
              <div className={albumStyles.caption}>
                <strong>{album.name}</strong>
                <span>
                  {album.count} {album.count === 1 ? 'elemento' : 'elementos'}
                </span>
              </div>
            </Link>
            <details
              className={albumStyles.actions}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && event.currentTarget.open) {
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector('summary')?.focus();
                }
              }}
            >
              <summary
                aria-label={`Opciones de ${album.name}`}
                title={`Opciones de ${album.name}`}
              >
                <Icon name="more" />
              </summary>
              <div className={albumStyles.menu}>
                <Link to={`/library?album=${album.id}&add=1`}>
                  Añadir fotos y vídeos
                </Link>
                <Button
                  variant="subtle"
                  type="button"
                  onClick={() => {
                    setEditing(album);
                    setError('');
                    setFormOpen(true);
                  }}
                >
                  Editar
                </Button>
                <Button
                  variant="danger"
                  type="button"
                  onClick={() => {
                    setError('');
                    setRemove(album.id);
                  }}
                >
                  Eliminar álbum
                </Button>
              </div>
            </details>
          </article>
        ))}
      </div>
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
    </>
  );
}

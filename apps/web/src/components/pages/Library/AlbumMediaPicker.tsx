import { useState } from 'react';
import { api, canManageLibrary, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './LibraryPage.module.css';
import { MediaImage } from './MediaImage';
import { useMediaCatalog } from './useMediaCatalog';

const noSearch = {};

export function AlbumMediaPicker({
  albumId,
  onAdded,
  onCancel,
}: {
  albumId: string;
  onAdded: (count: number) => void;
  onCancel: () => void;
}) {
  const { page, error, loadMore, loadingMore } = useMediaCatalog(
    'library',
    undefined,
    noSearch,
    albumId,
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  async function add() {
    if (!selected.length) return;
    setBusy(true);
    setFailure('');
    try {
      await api.changeAlbumItems(albumId, 'add', selected);
      onAdded(selected.length);
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel>
      <h2>Añadir fotos y vídeos</h2>
      {canManageLibrary() && (
        <p>Añadir a este álbum puede ampliar quién ve las fotografías.</p>
      )}
      {error && <Feedback error>{error}</Feedback>}
      {failure && <Feedback error>{failure}</Feedback>}
      {!page && !error && <Feedback>Cargando biblioteca…</Feedback>}
      {page?.items.length === 0 && (
        <Feedback>
          Tu biblioteca no tiene más archivos para este álbum.
        </Feedback>
      )}
      {!!page?.items.length && (
        <fieldset className={styles.picker} disabled={busy}>
          <legend>Elige los archivos que quieres añadir</legend>
          <div className={styles.grid}>
            {page.items.map((item) => {
              const picked = selected.includes(item.id);
              return (
                <label key={item.id} className={styles.card}>
                  <span className={styles.frame} aria-hidden="true">
                    {item.processingStatus === 'ready' ? (
                      <MediaImage id={item.id} kind="thumbnail" alt="" lazy />
                    ) : item.kind === 'video' ? (
                      'Vídeo'
                    ) : (
                      'Foto'
                    )}
                  </span>
                  <span className={styles.selection}>
                    <input
                      type="checkbox"
                      checked={picked}
                      disabled={!picked && selected.length >= 100}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setSelected((ids) =>
                          checked
                            ? [...ids, item.id]
                            : ids.filter((id) => id !== item.id),
                        );
                      }}
                    />
                    {item.title ?? item.originalName}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      <div className={styles.actions}>
        {page?.nextCursor && (
          <Button
            variant="secondary"
            disabled={busy || loadingMore}
            onClick={() => void loadMore()}
          >
            Cargar más
          </Button>
        )}
        <Button
          type="button"
          disabled={busy || !selected.length}
          onClick={() => void add()}
        >
          {busy
            ? 'Añadiendo…'
            : selected.length
              ? `Añadir ${selected.length} al álbum`
              : 'Añadir al álbum'}
        </Button>
        <Button
          type="button"
          variant="subtle"
          disabled={busy}
          onClick={onCancel}
        >
          Cancelar
        </Button>
      </div>
    </Panel>
  );
}

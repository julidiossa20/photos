import type { Album, MediaSearch } from '@photos/shared';
import { useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import { MediaSearchForm } from './MediaSearchForm';

export function SmartAlbumDialog({
  rules,
  album,
  onSaved,
  onClose,
}: {
  rules: MediaSearch;
  album?: Album;
  onSaved(value: Album): void;
  onClose(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(change: () => Promise<Album>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      onSaved(await change());
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={album ? 'Editar reglas' : 'Guardar álbum inteligente'}
      onClose={() => {
        if (!busy) onClose();
      }}
      wide={Boolean(album)}
      confirmUnsaved
    >
      {error && <Feedback error>{error}</Feedback>}
      {album ? (
        <MediaSearchForm
          initial={rules}
          editingRules
          busy={busy}
          onSearch={(updated) =>
            void save(() => api.updateAlbum(album.id, { rules: updated }))
          }
        />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const name = new FormData(event.currentTarget).get('name');
            if (typeof name === 'string')
              void save(() => api.createAlbum({ name, rules }));
          }}
        >
          <p>Los resultados se actualizan cuando cambia tu biblioteca.</p>
          <label>
            Nombre del álbum
            <input name="name" required maxLength={120} />
          </label>
          <Button type="submit" disabled={busy}>
            Guardar álbum
          </Button>
        </form>
      )}
    </Dialog>
  );
}

import type { Album, MediaSearch } from '@photos/shared';
import { useFormErrors } from '@photos/ui/useFormErrors';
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
  const formErrors = useFormErrors();
  async function save(change: () => Promise<Album>, form?: HTMLFormElement) {
    if (busy) return;
    setBusy(true);
    setError('');
    formErrors.clear();
    try {
      onSaved(await change());
    } catch (failure) {
      setError(formErrors.show(form ?? null, failure) ?? errorMessage(failure));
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
            const form = event.currentTarget;
            const name = new FormData(form).get('name');
            if (typeof name === 'string')
              void save(() => api.createAlbum({ name, rules }), form);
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

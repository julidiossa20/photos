import { useFormErrors } from '@photos/ui/useFormErrors';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';

export function ShareFamilySelection({ ids }: { ids: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        Publicar en carpetas
      </Button>
      {open && <ShareDialog ids={ids} onClose={() => setOpen(false)} />}
    </>
  );
}

function ShareDialog({ ids, onClose }: { ids: string[]; onClose(): void }) {
  const [folders, setFolders] = useState<{ id: string; name: string }[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const formErrors = useFormErrors();
  useEffect(() => {
    const active = new AbortController();
    void api.familyTree(active.signal).then(
      (tree) => {
        if (!active.signal.aborted)
          setFolders(tree.folders.filter(({ parentId }) => parentId === null));
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, []);
  async function save(form: HTMLFormElement) {
    const values = new FormData(form).getAll('folder').map(String);
    if (!values.length) {
      setError('Elige al menos una carpeta principal.');
      return;
    }
    setBusy(true);
    setError('');
    formErrors.clear();
    try {
      await api.shareFamilyPhotos(ids, values);
      setDone(true);
    } catch (failure) {
      setError(formErrors.show(form, failure) ?? errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Publicar en carpetas principales"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {error && <Feedback error>{error}</Feedback>}
      {done ? (
        <Feedback>Referencias publicadas.</Feedback>
      ) : folders ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save(event.currentTarget);
          }}
        >
          <p>
            Las personas autorizadas de las carpetas seleccionadas podrán
            consultar este contenido. Esto puede ampliar su audiencia.
          </p>
          <fieldset disabled={busy}>
            <legend>Carpetas de destino</legend>
            {folders.map(({ id, name }) => (
              <div key={id}>
                <label>
                  <input type="checkbox" name="folder" value={id} /> {name}
                </label>
              </div>
            ))}
            {!folders.length && (
              <p>Crea una carpeta principal para publicar.</p>
            )}
          </fieldset>
          <Button type="submit" disabled={busy || !folders.length}>
            Confirmar publicación
          </Button>
        </form>
      ) : (
        !error && <Feedback>Cargando carpetas…</Feedback>
      )}
    </Dialog>
  );
}

import { useState } from 'react';
import { api, errorMessage, selectedLibrary } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import { useFamilyStatus } from './familyState';

export function ShareFamilySelection({ ids }: { ids: string[] }) {
  const { status } = useFamilyStatus();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  if (
    selectedLibrary() !== 'private' ||
    !status?.role ||
    status.role === 'reader'
  )
    return null;
  async function share() {
    setBusy(true);
    setError('');
    try {
      await api.shareFamilyPhotos(ids);
      setOpen(false);
      setSent(true);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        disabled={!ids.length || ids.length > 100}
        onClick={() => {
          setSent(false);
          setError('');
          setOpen(true);
        }}
      >
        Compartir con la familia
      </Button>
      {ids.length > 100 && <p>Selecciona hasta 100 archivos para compartir.</p>}
      {sent && (
        <Feedback>
          {status.role === 'collaborator'
            ? 'Aportación enviada para revisión.'
            : 'Selección procesada para la biblioteca familiar.'}
        </Feedback>
      )}
      {open && (
        <Dialog
          title="Compartir con la familia"
          onClose={() => {
            if (!busy) setOpen(false);
          }}
        >
          <p>
            Enviar {ids.length} archivos a la biblioteca familiar. Tus archivos
            y su organización se conservan en tu biblioteca privada.
          </p>
          {error && <Feedback error>{error}</Feedback>}
          <Button type="button" disabled={busy} onClick={() => void share()}>
            {busy ? 'Compartiendo…' : 'Confirmar y compartir'}
          </Button>
        </Dialog>
      )}
    </>
  );
}

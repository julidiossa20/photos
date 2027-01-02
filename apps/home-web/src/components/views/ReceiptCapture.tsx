import {
  isNative,
  nativeErrorCode,
  PhotosFiles,
  PhotosTransfer,
} from '@photos/native';
import { actionError, transferRequests } from '@photos/native/panels';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { useState } from 'react';

/**
 * Android: photographs or picks a receipt and sends it to the Documents
 * inbox through the background queue. Linking stays with the existing picker
 * once Documents has received the file.
 */
export function ReceiptCapture() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  if (!isNative()) return null;

  async function send(source: 'capture' | 'manual') {
    setBusy(true);
    setError('');
    try {
      const files =
        source === 'capture'
          ? [(await PhotosFiles.capturePhoto()).file]
          : (
              await PhotosFiles.pickDocuments({
                multiple: false,
                mimeTypes: ['application/pdf', 'image/*'],
              })
            ).files;
      if (!files.length) return;
      await PhotosTransfer.enqueue({
        items: transferRequests(files, 'document', source),
      });
      setSent(true);
    } catch (reason) {
      setError(
        actionError(nativeErrorCode(reason), 'No se pudo enviar el recibo.'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="home-receipt-capture">
      <p>¿Aún no está en Documents? Súbelo desde el teléfono:</p>
      <div className="home-receipt-actions">
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => void send('capture')}
        >
          Fotografiar recibo
        </Button>
        <Button
          type="button"
          variant="subtle"
          disabled={busy}
          onClick={() => void send('manual')}
        >
          Elegir archivo
        </Button>
      </div>
      {error && <Feedback error>{error}</Feedback>}
      {sent && (
        <Feedback>
          El recibo se está enviando a la bandeja de entrada de Documents.
          Cuando termine, búscalo aquí para vincularlo.
        </Feedback>
      )}
    </div>
  );
}

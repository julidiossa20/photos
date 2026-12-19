import { useState } from 'react';
import { Button } from './Button';
import styles from './ConfirmDialog.module.css';
import { Dialog } from './Dialog';
import { Feedback } from './Feedback';

export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm(): Promise<void> | void;
  onClose(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Dialog title={title} onClose={onClose}>
      <div className={styles.body}>
        <p>{message}</p>
        {error && <Feedback error>{error}</Feedback>}
        <div className={styles.actions}>
          <Button
            variant={danger ? 'danger' : undefined}
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError('');
              Promise.resolve(onConfirm())
                .then(onClose, (failure: unknown) => {
                  setError(
                    failure instanceof Error
                      ? failure.message
                      : 'La operación no pudo completarse.',
                  );
                })
                .finally(() => setBusy(false));
            }}
          >
            {confirmLabel}
          </Button>
          <Button variant="subtle" onClick={onClose}>
            {cancelLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

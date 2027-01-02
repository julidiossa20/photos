import { receiptLinkMessages } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { useEffect, useState } from 'react';
import { message } from '../../client';
import {
  discardReceiptLink,
  type PendingReceiptLink,
  pendingReceiptLinks,
  retryReceiptLink,
} from '../../services/receiptUpload';

/**
 * Receipts already stored in Documents whose link to a bill or movement is
 * still pending. Retrying checks permissions again on the server; discarding
 * only forgets the link, never the document.
 */
export function PendingReceiptLinks({
  kind,
  refresh,
  changed,
}: {
  kind: PendingReceiptLink['kind'];
  refresh: unknown;
  changed: () => void;
}) {
  const [rows, setRows] = useState<PendingReceiptLink[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    void refresh;
    let active = true;
    pendingReceiptLinks().then(
      (items) => {
        if (active) setRows(items.filter((item) => item.kind === kind));
      },
      () => {
        if (active) setRows([]);
      },
    );
    return () => {
      active = false;
    };
  }, [kind, refresh]);

  async function run(row: PendingReceiptLink, discard: boolean) {
    setBusy(row.id);
    setError('');
    try {
      if (discard) await discardReceiptLink(row.id);
      else {
        const outcome = await retryReceiptLink(row.id);
        if (outcome.status === 'pending') {
          setRows((current) =>
            current.map((item) =>
              item.id === row.id ? { ...item, reason: outcome.reason } : item,
            ),
          );
          return;
        }
        changed();
      }
      setRows((current) => current.filter((item) => item.id !== row.id));
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy('');
    }
  }

  if (!rows.length) return null;
  return (
    <section
      className="home-pending-receipts"
      aria-label="Recibos por vincular"
    >
      <h3>Recibos por vincular</h3>
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <p>
              <strong>{row.document ?? 'Documento no disponible'}</strong>
              {' → '}
              {row.record ?? 'Registro no disponible'}
            </p>
            <p className="home-muted">{receiptLinkMessages[row.reason]}</p>
            <div className="home-actions">
              <Button
                type="button"
                variant="secondary"
                disabled={Boolean(busy)}
                onClick={() => void run(row, false)}
              >
                Reintentar vínculo
              </Button>
              <Button
                type="button"
                variant="subtle"
                disabled={Boolean(busy)}
                onClick={() => void run(row, true)}
              >
                Descartar
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {error && <Feedback error>{error}</Feedback>}
    </section>
  );
}

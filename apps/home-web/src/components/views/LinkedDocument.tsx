import { annexKindLabel, type DocumentItem } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { StatusBadge } from '@photos/ui/StatusBadge';
import { useEffect, useState } from 'react';
import { api } from '../../client';
import './linkedDocument.css';

/**
 * Link to a Documents record plus the annexes the member may read. Payment
 * receipts stand out, but consulting them never changes the bill status.
 */
export function LinkedDocument({
  id,
  eager = false,
}: {
  id: string;
  eager?: boolean;
}) {
  const [requested, setRequested] = useState(eager);
  const [annexes, setAnnexes] = useState<DocumentItem[]>();
  useEffect(() => {
    if (!requested) return;
    const controller = new AbortController();
    void api
      .documents<DocumentItem[]>(
        `/${encodeURIComponent(id)}/annexes`,
        {},
        controller.signal,
      )
      .then(
        (items) => {
          if (!controller.signal.aborted)
            setAnnexes(Array.isArray(items) ? items : []);
        },
        () => {
          // Without access to Documents the link keeps working on its own.
          if (!controller.signal.aborted) setAnnexes([]);
        },
      );
    return () => controller.abort();
  }, [id, requested]);
  const receipts = annexes?.filter(
    (item) => item.annexKind === 'payment_receipt',
  );
  return (
    <div className="home-linked-document">
      <a href={`/documents/view/${id}`}>Abrir documento</a>
      {!requested && (
        <Button variant="subtle" onClick={() => setRequested(true)}>
          Ver anexos
        </Button>
      )}
      {requested && !annexes && <small role="status">Cargando anexos…</small>}
      {annexes && annexes.length === 0 && !eager && (
        <small>Este documento no tiene anexos que puedas consultar.</small>
      )}
      {annexes && annexes.length > 0 && (
        <>
          <ul aria-label="Documentos anexos">
            {annexes.map((annex) => (
              <li key={annex.id}>
                <a href={`/documents/view/${annex.id}`}>{annex.name}</a>
                {annex.annexKind === 'payment_receipt' ? (
                  <StatusBadge tone="success">
                    {annexKindLabel(annex)}
                  </StatusBadge>
                ) : (
                  <small>{annexKindLabel(annex)}</small>
                )}
              </li>
            ))}
          </ul>
          {receipts && receipts.length > 0 && (
            <small>
              El justificante adjunto es informativo: registra el pago en la
              factura para marcarla como pagada.
            </small>
          )}
        </>
      )}
    </div>
  );
}

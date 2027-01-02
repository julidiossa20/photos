import {
  isNative,
  nativeErrorCode,
  PhotosFiles,
  PhotosTransfer,
  type TransferItem,
} from '@photos/native';
import { actionError, transferRequests } from '@photos/native/panels';
import {
  type ReceiptLink,
  type ReceiptLinkOutcome,
  receiptLinkMessages,
  type UploadResult,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { useEffect, useRef, useState } from 'react';
import { message } from '../../client';
import {
  pendingReceiptLinks,
  retryReceiptLink,
  uploadReceipt,
} from '../../services/receiptUpload';

type Pending = Extract<ReceiptLinkOutcome, { status: 'pending' }>;
type State =
  | { phase: 'idle' }
  | { phase: 'sending'; percent?: number }
  | { phase: 'queued'; transfer: string }
  | { phase: 'linked' }
  | { phase: 'pending'; reason: Pending['reason']; pendingId?: string }
  | { phase: 'error'; error: string };

const finished = ['completed', 'duplicate'];

/**
 * Photographs or picks a receipt and uploads it already tied to this bill or
 * movement. The server stores it in Documents and links it; when the link is
 * not possible yet, it stays pending here with a retry.
 */
export function ReceiptCapture({
  target,
  onLinked,
}: {
  target: ReceiptLink;
  onLinked: () => void;
}) {
  const [state, setState] = useState<State>({ phase: 'idle' });
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const linked = useRef(onLinked);
  linked.current = onLinked;
  const native = isNative();
  const transfer = state.phase === 'queued' ? state.transfer : undefined;

  useEffect(() => {
    if (!transfer) return;
    let active = true;
    async function check() {
      const { items } = await PhotosTransfer.list();
      const item = items.find((candidate) => candidate.id === transfer);
      if (active && item) settle(item);
    }
    function settle(item: TransferItem) {
      if (item.status === 'failed' || item.status === 'cancelled')
        setState({
          phase: 'error',
          error: item.error ?? 'No se pudo enviar el recibo.',
        });
      else if (finished.includes(item.status)) {
        if (item.link?.status === 'linked') {
          setState({ phase: 'linked' });
          linked.current();
        } else void pendingFromServer();
      }
    }
    async function pendingFromServer() {
      const rows = await pendingReceiptLinks().catch(() => []);
      const row = rows.find(
        (candidate) =>
          candidate.kind === target.kind && candidate.target === target.id,
      );
      if (!active) return;
      setState(
        row
          ? { phase: 'pending', reason: row.reason, pendingId: row.id }
          : { phase: 'pending', reason: 'failed' },
      );
    }
    const listener = PhotosTransfer.addListener('transferChanged', () => {
      void check();
    });
    void check();
    return () => {
      active = false;
      void listener.then((handle) => handle.remove());
    };
  }, [transfer, target.kind, target.id]);

  function done() {
    setState({ phase: 'linked' });
    linked.current();
  }

  function report(result: UploadResult) {
    if (result.rejected)
      setState({
        phase: 'error',
        error:
          'Este archivo ya se descartó en Documents. Elige otro recibo o revisa la papelera.',
      });
    else if (result.link?.status === 'linked') done();
    else if (result.link?.status === 'pending')
      setState({
        phase: 'pending',
        reason: result.link.reason,
        pendingId: result.link.pendingId,
      });
    else setState({ phase: 'pending', reason: 'failed' });
  }

  async function sendFile(file: File | undefined) {
    if (!file) return;
    setState({ phase: 'sending', percent: 0 });
    try {
      report(
        await uploadReceipt(file, target, (sent) =>
          setState({
            phase: 'sending',
            percent: Math.round((sent / file.size) * 100),
          }),
        ),
      );
    } catch (reason) {
      setState({ phase: 'error', error: message(reason) });
    }
  }

  async function sendNative(source: 'capture' | 'manual') {
    setState({ phase: 'sending' });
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
      if (!files.length) {
        setState({ phase: 'idle' });
        return;
      }
      const { ids } = await PhotosTransfer.enqueue({
        items: transferRequests(files, 'document', source).map((request) => ({
          ...request,
          link: target,
        })),
      });
      setState(
        ids[0] ? { phase: 'queued', transfer: ids[0] } : { phase: 'idle' },
      );
    } catch (reason) {
      setState({
        phase: 'error',
        error: actionError(
          nativeErrorCode(reason),
          'No se pudo enviar el recibo.',
        ),
      });
    }
  }

  async function retry(pendingId: string) {
    setState({ phase: 'sending' });
    try {
      const outcome = await retryReceiptLink(pendingId);
      if (outcome.status === 'linked') done();
      else
        setState({
          phase: 'pending',
          reason: outcome.reason,
          pendingId: outcome.pendingId,
        });
    } catch (reason) {
      setState({ phase: 'error', error: message(reason) });
    }
  }

  const busy = state.phase === 'sending' || state.phase === 'queued';
  return (
    <div className="home-receipt-capture">
      <p>
        ¿Aún no está en Documents? Súbelo y quedará vinculado a este registro:
      </p>
      <div className="home-receipt-actions">
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() =>
            native ? void sendNative('capture') : camera.current?.click()
          }
        >
          Fotografiar recibo
        </Button>
        <Button
          type="button"
          variant="subtle"
          disabled={busy}
          onClick={() =>
            native ? void sendNative('manual') : picker.current?.click()
          }
        >
          Elegir archivo
        </Button>
      </div>
      {!native && (
        <>
          <input
            ref={camera}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            aria-label="Foto del recibo"
            onChange={(event) => {
              void sendFile(event.currentTarget.files?.[0]);
              event.currentTarget.value = '';
            }}
          />
          <input
            ref={picker}
            type="file"
            accept="application/pdf,image/*"
            hidden
            aria-label="Archivo del recibo"
            onChange={(event) => {
              void sendFile(event.currentTarget.files?.[0]);
              event.currentTarget.value = '';
            }}
          />
        </>
      )}
      <div aria-live="polite">
        {state.phase === 'sending' && (
          <Feedback>
            {state.percent === undefined
              ? 'Enviando el recibo…'
              : `Subiendo el recibo: ${state.percent} %`}
          </Feedback>
        )}
        {state.phase === 'queued' && (
          <Feedback>
            El recibo se está enviando. Puedes cerrar esta ventana: se vinculará
            al terminar.
          </Feedback>
        )}
        {state.phase === 'linked' && (
          <Feedback>Recibo guardado en Documents y vinculado.</Feedback>
        )}
        {state.phase === 'pending' && (
          <Feedback error={state.reason !== 'document_pending'}>
            El recibo está en Documents, pero falta vincularlo.{' '}
            {receiptLinkMessages[state.reason]}
            {state.pendingId && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  if (state.pendingId) void retry(state.pendingId);
                }}
              >
                Reintentar vínculo
              </Button>
            )}
          </Feedback>
        )}
        {state.phase === 'error' && <Feedback error>{state.error}</Feedback>}
      </div>
    </div>
  );
}

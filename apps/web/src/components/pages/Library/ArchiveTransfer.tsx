import type { TakeoutPreparation, TakeoutPreview } from '@photos/shared';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { OperationProgress } from '@photos/ui/OperationProgress';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import ui from './LibraryUpload.module.css';

const chunkSize = 16 * 1024 ** 2;
const mb = (size: number) =>
  (size / 1024 ** 2).toLocaleString('es', { maximumFractionDigits: 1 }) +
  ' MiB';

async function checksum(blob: Blob) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    await blob.arrayBuffer(),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

async function transfer(
  id: string,
  index: number,
  file: File,
  signal: AbortSignal,
  progress: (bytes: number) => void,
) {
  const receipts = await api.takeoutReceipts(id, index, signal);
  if (receipts.received && !receipts.chunks.length) return;
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    signal.throwIfAborted();
    const block = file.slice(offset, offset + chunkSize);
    const digest = await checksum(block);
    const previous = receipts.chunks[offset / chunkSize];
    if (previous) {
      if (previous !== digest)
        throw Error(
          'El archivo no coincide con los fragmentos guardados. Selecciona el ZIP original.',
        );
      continue;
    }
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      try {
        await api.sendTakeoutChunk(id, index, offset, block, digest, signal);
        break;
      } catch (error) {
        if (
          signal.aborted ||
          attempt >= 3 ||
          (error instanceof Error &&
            'status' in error &&
            typeof error.status === 'number' &&
            error.status >= 400 &&
            error.status < 500 &&
            ![408, 429].includes(error.status))
        )
          throw error;
        await new Promise((resolve) =>
          window.setTimeout(resolve, 1000 * 2 ** attempt),
        );
      }
    }
    progress(block.size);
  }
}

async function waitForAnalysis(key: string, signal: AbortSignal) {
  for (;;) {
    signal.throwIfAborted();
    const state = await api.archiveAnalysis(key, signal);
    if (state.phase === 'ready' && state.preview) return state.preview;
    if (state.phase === 'failed')
      throw Error(
        'No se pudo analizar la copia. Revisa los originales y el espacio disponible. Puedes reintentarlo sin volver a enviar los archivos.',
      );
    if (state.phase === 'uploading')
      throw Error('Hay archivos pendientes de transferencia.');
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        resolve();
      };
      const timer = window.setTimeout(finish, 2000);
      signal.addEventListener('abort', finish, { once: true });
      if (signal.aborted) finish();
    });
  }
}
export function ArchiveTransfer({
  bundle,
  clearBundle,
  pending,
  disabled,
  onBusy,
  refresh,
  onReady,
}: {
  bundle?: File | undefined;
  clearBundle: () => void;
  pending: TakeoutPreparation[];
  disabled: boolean;
  onBusy: (value: boolean) => void;
  refresh: () => Promise<void>;
  onReady: (id: string, preview: TakeoutPreview) => void;
}) {
  const [id, setId] = useState(
    () =>
      pending.find((p) => p.analysis)?.id ??
      (pending.length === 1 ? (pending[0]?.id ?? '') : ''),
  );
  const [files, setFiles] = useState<File[]>([]);
  const [issue, setIssue] = useState('');
  const [stats, setStats] = useState<{
    sent: number;
    total: number;
    rate: number;
    done: number;
    count: number;
  }>();
  const request = useRef<AbortController | null>(null);
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const saved = pending.find((p) => p.id === id);
  const directory = Boolean(
    bundle || saved?.parts[0]?.folder || pending[0]?.parts[0]?.folder,
  );
  useEffect(
    () => () => {
      request.current?.abort();
    },
    [],
  );
  const prior = pending.find(
    (p) =>
      p.parts[0]?.folder &&
      p.parts[0].name === bundle?.name &&
      p.parts[0].size === bundle?.size,
  )?.id;
  useEffect(() => {
    if (!bundle) return;
    setId(prior ?? '');
    setFiles([bundle]);
    setIssue('');
    setStats(undefined);
  }, [bundle, prior]);
  const showAnalysis = useEffectEvent(onReady);
  useEffect(() => {
    if (
      !id &&
      pending.length === 1 &&
      pending[0]?.analysis &&
      !files.length &&
      !bundle
    )
      setId(pending[0].id);
  }, [id, pending, files.length, bundle]);
  useEffect(() => {
    if (!saved || sending || !saved.analysis || saved.analysis === 'failed')
      return;
    const control = new AbortController();
    void waitForAnalysis(saved.id, control.signal).then(
      (result) => {
        if (!control.signal.aborted) showAnalysis(saved.id, result);
      },
      (error) => {
        if (!control.signal.aborted) setIssue(errorMessage(error));
      },
    );
    return () => control.abort();
  }, [saved, sending]);
  async function discard() {
    if (!saved || disabled || request.current) return;
    onBusy(true);
    try {
      await api.discardTakeoutArchives(saved.id);
      clearBundle();
      setId('');
      setFiles([]);
      setStats(undefined);
      setIssue('');
      await refresh();
    } catch (error) {
      setIssue(errorMessage(error));
    } finally {
      onBusy(false);
    }
  }
  async function send() {
    if (request.current || disabled) return;
    const controller = new AbortController();
    request.current = controller;
    onBusy(true);
    setSending(true);
    setIssue('');
    try {
      if (!crypto.subtle)
        throw Error(
          'Abre Photos mediante HTTPS para comprobar la integridad del ZIP.',
        );
      if (!saved && id)
        throw Error(
          'Actualiza las transferencias pendientes antes de continuar.',
        );
      const plan =
        saved?.parts ??
        files.map((file) => ({
          name: file.name,
          size: file.size,
          received: false,
          uploaded: 0,
        }));
      const sources = plan.map((part) =>
        files.find(
          (file) => file.name === part.name && file.size === part.size,
        ),
      );
      if (!plan.length || plan.some((part, i) => !part.received && !sources[i]))
        throw Error(
          'Selecciona los ZIP pendientes con su nombre y tamaño originales.',
        );
      const key =
        saved?.id ??
        (
          await api.prepareTakeoutArchives(
            plan.map(({ name, size }) => ({
              name,
              size,
              folder: bundle ? true : undefined,
            })),
          )
        ).id;
      setId(key);
      const total = plan.reduce((sum, p) => sum + p.size, 0);
      const start = plan.reduce(
        (sum, p) => sum + (p.uploaded ?? (p.received ? p.size : 0)),
        0,
      );
      const time = performance.now();
      let sent = start;
      let done = plan.filter((p) => p.received).length;
      const update = () =>
        setStats({
          sent,
          total,
          done,
          count: plan.length,
          rate: ((sent - start) * 1000) / Math.max(1, performance.now() - time),
        });
      update();
      for (const [index, part] of plan.entries()) {
        const file = sources[index];
        if (part.received && !file) continue;
        if (!file) throw Error('Faltan los originales.');
        await transfer(key, index, file, controller.signal, (bytes) => {
          sent += bytes;
          update();
        });
        if (!part.received) done++;
        update();
      }
      controller.signal.throwIfAborted();
      if (
        saved?.analysis !== 'ready' &&
        saved?.analysis !== 'queued' &&
        saved?.analysis !== 'checking'
      )
        await api.queueArchiveAnalysis(key, controller.signal);
      const preview = await waitForAnalysis(key, controller.signal);
      onReady(key, preview);
      setFiles([]);
      setId('');
      setStats(undefined);
    } catch (e) {
      setIssue(
        controller.signal.aborted
          ? 'Transferencia pausada. Los fragmentos confirmados se conservan.'
          : e instanceof Error
            ? e.message
            : errorMessage(e),
      );
    } finally {
      try {
        await refresh();
      } finally {
        request.current = null;
        onBusy(false);
        setSending(false);
      }
    }
  }
  return (
    <section
      className={ui.archivePanel}
      aria-label={directory ? 'Transferencia de carpeta' : 'Transferencia ZIP'}
    >
      <h3>
        {directory
          ? 'Carpeta por fragmentos'
          : 'Archivos ZIP de Google Takeout'}
      </h3>
      {bundle && (
        <p>Carpeta preparada: {mb(bundle.size)}. Pulsa enviar o continuar.</p>
      )}
      {saved?.parts[0]?.folder &&
        !bundle &&
        !saved.parts.every((p) => p.received) && (
          <p>
            Selecciona la carpeta original para verificar los fragmentos ya
            recibidos.
          </p>
        )}
      {!!pending.length && (
        <label>
          Continuar una transferencia
          <select
            value={id}
            disabled={disabled || sending}
            onChange={(event) => {
              clearBundle();
              setId(event.target.value);
              setFiles([]);
              setStats(undefined);
              setIssue('');
            }}
          >
            <option value="">Nueva transferencia</option>
            {pending.map((item) => (
              <option key={item.id} value={item.id}>
                {item.parts[0]?.name} ·{' '}
                {mb(item.parts.reduce((sum, p) => sum + (p.uploaded ?? 0), 0))}{' '}
                guardados · {item.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
      )}
      {saved && !sending && (
        <OperationProgress
          operation={{
            id: `saved-${saved.id}`,
            name: saved.parts[0]?.name ?? 'Transferencia guardada',
            icon: 'archive',
            status:
              saved.analysis === 'ready'
                ? 'completed'
                : saved.analysis === 'failed'
                  ? 'failed'
                  : saved.analysis === 'checking'
                    ? 'running'
                    : 'queued',
            detail: saved.analysis
              ? {
                  queued: 'Análisis en espera',
                  checking: 'Verificando los originales',
                  ready: 'Vista previa disponible',
                  failed: 'Revisión interrumpida. Puedes volver a analizar.',
                }[saved.analysis]
              : 'Transferencia en pausa',
            completedItems: saved.parts.filter((p) => p.received).length,
            totalItems: saved.parts.length,
            transferredBytes: saved.parts.reduce(
              (n, p) => n + (p.uploaded ?? 0),
              0,
            ),
            totalBytes: saved.parts.reduce((n, p) => n + p.size, 0),
          }}
        />
      )}
      {saved && (
        <ul className={ui.archiveFiles}>
          {saved.parts.map((p) => (
            <li key={p.name}>
              <span title={p.name}>{p.name}</span>
              <progress
                aria-label={`Enviado de ${p.name}`}
                value={p.uploaded ?? 0}
                max={p.size}
              />
              <small>
                {mb(p.uploaded ?? 0)} de {mb(p.size)}
              </small>
              <b>
                {p.received
                  ? 'Recibido'
                  : p.uploaded
                    ? 'En pausa'
                    : 'En espera'}
              </b>
            </li>
          ))}
        </ul>
      )}
      {!directory && (
        <label>
          Selecciona los ZIP originales
          <input
            key={id}
            type="file"
            accept=".zip"
            multiple
            disabled={disabled || sending}
            onChange={(event) => {
              setFiles(Array.from(event.target.files ?? []));
              setIssue('');
            }}
          />
        </label>
      )}
      {stats && (
        <OperationProgress
          operation={{
            id: 'archive-transfer',
            name: bundle ? 'Envío de la carpeta' : 'Envío de ZIP',
            icon: 'upload',
            status: sending ? 'running' : 'queued',
            detail:
              sending && stats.sent === stats.total
                ? 'Verificando el contenido y preparando la vista previa…'
                : sending
                  ? 'Enviando. Si cierras la página, la transferencia queda en pausa y podrás continuarla.'
                  : 'Transferencia en pausa',
            completedItems: stats.done,
            totalItems: stats.count,
            transferredBytes: stats.sent,
            totalBytes: stats.total,
            bytesPerSecond:
              sending && stats.sent < stats.total && stats.rate > 0
                ? stats.rate
                : undefined,
          }}
        />
      )}
      {saved && (
        <p>Guardado hasta {new Date(saved.expiresAt).toLocaleString('es')}.</p>
      )}
      {saved && !sending && (
        <Button
          variant="secondary"
          disabled={disabled}
          onClick={() => setConfirming(true)}
        >
          Cancelar transferencia
        </Button>
      )}
      {confirming && saved && (
        <ConfirmDialog
          title="Cancelar la transferencia"
          message={`Se borrarán los datos temporales de ${saved.parts[0]?.name ?? 'la carpeta'}. Para continuar tendrás que enviarlos de nuevo.`}
          confirmLabel="Cancelar transferencia"
          cancelLabel="Conservar"
          danger
          onConfirm={discard}
          onClose={() => setConfirming(false)}
        />
      )}
      {issue && <Feedback>{issue}</Feedback>}
      {sending ? (
        <Button onClick={() => request.current?.abort()}>
          {stats && stats.sent === stats.total
            ? 'Cerrar seguimiento'
            : 'Pausar transferencia'}
        </Button>
      ) : (
        <Button
          disabled={
            disabled ||
            (!files.length && !saved?.parts.every((p) => p.received))
          }
          onClick={() => void send()}
        >
          {saved
            ? saved.analysis === 'ready'
              ? 'Ver resultados'
              : saved.analysis === 'failed'
                ? 'Reintentar análisis'
                : 'Continuar y analizar'
            : bundle
              ? 'Enviar y analizar carpeta'
              : 'Enviar y analizar ZIP'}
        </Button>
      )}
    </section>
  );
}

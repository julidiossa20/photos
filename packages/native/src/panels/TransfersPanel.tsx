import { Button } from '@photos/ui/Button';
import { Card } from '@photos/ui/Card';
import { Feedback } from '@photos/ui/Feedback';
import { IconButton } from '@photos/ui/IconButton';
import { formatBytes, formatDuration } from '@photos/ui/OperationProgress';
import { StatusBadge, type StatusTone } from '@photos/ui/StatusBadge';
import type { TransferItem, TransferTarget } from '../plugins/photosTransfer';
import styles from './Panels.module.css';
import { isFinished, itemLabel, type QueuePhase } from './transferState';
import { useTransferQueue } from './useTransferQueue';

const tones: Record<QueuePhase, StatusTone> = {
  empty: 'neutral',
  uploading: 'info',
  processing: 'info',
  waiting_wifi: 'warning',
  waiting_network: 'warning',
  waiting_charging: 'warning',
  paused: 'neutral',
  queued: 'neutral',
  failed: 'danger',
  completed: 'success',
};

type Queue = ReturnType<typeof useTransferQueue>;

/** Numbers and state of the whole queue, with pause and resume. */
export function TransferSummary({ queue }: { queue: Queue }) {
  const { summary, speed, eta } = queue;
  if (summary.phase === 'empty') return null;
  const active = summary.pending > 0;
  const facts = [
    `${summary.done} de ${summary.total} archivos`,
    `${formatBytes(summary.bytesSent)} de ${formatBytes(summary.bytes)}`,
    speed !== undefined && `${formatBytes(speed)}/s`,
    eta !== undefined && `Quedan ${formatDuration(eta)}`,
  ].filter(Boolean);
  return (
    <div className={styles.summary} aria-live="polite">
      <div className={styles.row}>
        <StatusBadge tone={tones[summary.phase]}>{summary.label}</StatusBadge>
        {summary.percent !== undefined && active && (
          <span>{summary.percent} %</span>
        )}
      </div>
      {active && (
        <progress
          aria-label="Progreso de las cargas"
          max={100}
          value={summary.percent}
        />
      )}
      <p className={styles.facts}>{facts.join(' · ')}</p>
      {summary.phase === 'processing' && (
        <p className={styles.facts}>
          Los archivos ya llegaron; el servidor los está preparando.
        </p>
      )}
      <div className={styles.row}>
        {active &&
          (summary.phase === 'paused' ? (
            <Button variant="secondary" onClick={() => void queue.resume()}>
              Reanudar
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => void queue.pause()}>
              Pausar
            </Button>
          ))}
        {summary.failed > 0 && (
          <Button variant="secondary" onClick={() => void queue.retry()}>
            Reintentar errores
          </Button>
        )}
      </div>
    </div>
  );
}

function TransferRow({ item, queue }: { item: TransferItem; queue: Queue }) {
  const finished = isFinished(item);
  const detail =
    item.status === 'uploading' && item.size > 0
      ? `${itemLabel(item, queue.wifiOnly)} · ${formatBytes(
          Math.min(item.bytesSent, item.size),
        )} de ${formatBytes(item.size)}`
      : `${itemLabel(item, queue.wifiOnly)} · ${formatBytes(item.size)}`;
  return (
    <li className={styles.item} data-state={item.status}>
      <span>
        <strong>{item.name}</strong>
        <small>{detail}</small>
      </span>
      {!finished && (
        <span className={styles.itemActions}>
          {item.status === 'failed' && (
            <Button variant="compact" onClick={() => void queue.retry(item.id)}>
              Reintentar
            </Button>
          )}
          <IconButton
            icon="close"
            label={`Cancelar ${item.name}`}
            onClick={() => void queue.cancel(item.id)}
          />
        </span>
      )}
    </li>
  );
}

function Section({
  title,
  items,
  queue,
}: {
  title: string;
  items: TransferItem[];
  queue: Queue;
}) {
  if (!items.length) return null;
  return (
    <section className={styles.stack} aria-label={title}>
      <h3>
        {title} ({items.length})
      </h3>
      <ul className={styles.list}>
        {items.map((item) => (
          <TransferRow key={item.id} item={item} queue={queue} />
        ))}
      </ul>
    </section>
  );
}

/** Pending, failed and finished transfers of the phone, with their actions. */
export function TransfersPanel({
  target,
  title = 'Cargas del teléfono',
}: {
  target?: TransferTarget;
  title?: string;
} = {}) {
  const queue = useTransferQueue(target);
  const byNewest = [...queue.items].sort(
    (a, b) => Number(new Date(b.updatedAt)) - Number(new Date(a.updatedAt)),
  );
  const failed = byNewest.filter((item) => item.status === 'failed');
  const done = byNewest.filter(
    (item) => item.status === 'completed' || item.status === 'duplicate',
  );
  const pending = byNewest.filter(
    (item) => !isFinished(item) && item.status !== 'failed',
  );
  return (
    <Card
      title={title}
      description="Los archivos se envían aunque cierres la aplicación."
      actions={
        done.length > 0 && (
          <Button variant="subtle" onClick={() => void queue.clearFinished()}>
            Limpiar terminados
          </Button>
        )
      }
    >
      <div className={styles.stack}>
        {queue.error && <Feedback error>{queue.error}</Feedback>}
        <TransferSummary queue={queue} />
        {queue.loaded && !queue.items.length && (
          <p className={styles.facts}>No hay cargas pendientes.</p>
        )}
        <Section title="Pendientes" items={pending} queue={queue} />
        <Section title="Errores" items={failed} queue={queue} />
        <Section title="Respaldados" items={done} queue={queue} />
      </div>
    </Card>
  );
}

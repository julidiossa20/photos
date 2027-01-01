import { type ReactNode, useRef } from 'react';
import { Icon, type IconName } from './Icon';
import styles from './OperationProgress.module.css';
import { StatusBadge, type StatusTone } from './StatusBadge';

export type OperationStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'handed-off';

export type Operation = {
  id: string;
  name: string;
  icon?: IconName;
  status: OperationStatus;
  /** Real phase reported by the source, e.g. "Analizando metadatos". */
  detail?: string;
  /** Percentage reported by the source when it does not expose items or bytes. */
  percent?: number;
  completedItems?: number;
  totalItems?: number;
  transferredBytes?: number;
  totalBytes?: number;
  /** Measured bytes per second; never estimated from a timer. */
  bytesPerSecond?: number;
  /** Time of the last report from the source, in ms since epoch. */
  updatedAt?: number;
  error?: string;
  result?: string;
  actions?: ReactNode;
};

const statusText: Record<OperationStatus, [string, StatusTone]> = {
  queued: ['En cola', 'neutral'],
  running: ['En curso', 'info'],
  completed: ['Completado', 'success'],
  failed: ['Con errores', 'danger'],
  cancelled: ['Cancelado', 'neutral'],
  'handed-off': ['Descarga iniciada', 'success'],
};

const number = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

export function formatBytes(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${number.format(value)} ${units[unit]}`;
}

export function formatDuration(seconds: number) {
  const total = Math.max(1, Math.round(seconds));
  if (total < 60) return `${total} s`;
  const minutes = Math.round(total / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min`;
}

/** Percentage only when the source reports real totals; undefined means indeterminate. */
export function operationPercent(operation: Operation) {
  if (operation.status === 'completed') return 100;
  if (operation.percent !== undefined)
    return Math.max(0, Math.min(100, Math.floor(operation.percent)));
  const { transferredBytes, totalBytes, completedItems, totalItems } =
    operation;
  if (totalBytes && transferredBytes !== undefined)
    return Math.min(100, Math.floor((transferredBytes / totalBytes) * 100));
  if (totalItems && completedItems !== undefined)
    return Math.min(100, Math.floor((completedItems / totalItems) * 100));
  return undefined;
}

export function remainingSeconds(operation: Operation) {
  const { transferredBytes, totalBytes, bytesPerSecond } = operation;
  if (
    operation.status !== 'running' ||
    !bytesPerSecond ||
    !totalBytes ||
    transferredBytes === undefined
  )
    return undefined;
  return Math.max(0, totalBytes - transferredBytes) / bytesPerSecond;
}

/** Measures the transfer rate from real progress events (moving average). */
export function useTransferRate(bytes: number | undefined) {
  const sample = useRef<{ bytes: number; at: number; rate?: number }>(
    undefined,
  );
  if (bytes === undefined) {
    sample.current = undefined;
    return undefined;
  }
  const now = Date.now();
  const previous = sample.current;
  if (!previous || bytes < previous.bytes) {
    sample.current = { bytes, at: now };
    return undefined;
  }
  const elapsed = (now - previous.at) / 1000;
  if (elapsed < 0.5) return previous.rate;
  const instant = (bytes - previous.bytes) / elapsed;
  const rate =
    previous.rate === undefined ? instant : previous.rate * 0.7 + instant * 0.3;
  sample.current = { bytes, at: now, rate };
  return rate;
}

function relativeAge(milliseconds: number) {
  const seconds = Math.round(milliseconds / 1000);
  if (seconds < 60) return `hace ${seconds} s`;
  return `hace ${Math.round(seconds / 60)} min`;
}

export function OperationProgress({
  operation,
  now = Date.now(),
  staleAfterMs = 15_000,
}: {
  operation: Operation;
  /** Reference time; pass the time of the last poll to keep renders pure. */
  now?: number;
  staleAfterMs?: number;
}) {
  const percent = operationPercent(operation);
  const remaining = remainingSeconds(operation);
  const [label, tone] = statusText[operation.status];
  const active =
    operation.status === 'running' || operation.status === 'queued';
  const stale =
    active &&
    operation.updatedAt !== undefined &&
    now - operation.updatedAt > staleAfterMs;
  const facts = [
    operation.totalItems !== undefined &&
      `${operation.completedItems ?? 0} de ${operation.totalItems} archivos`,
    operation.totalBytes !== undefined &&
      `${formatBytes(operation.transferredBytes ?? 0)} de ${formatBytes(operation.totalBytes)}`,
    operation.status === 'running' &&
      operation.bytesPerSecond !== undefined &&
      `${formatBytes(operation.bytesPerSecond)}/s`,
    remaining !== undefined && `Quedan ${formatDuration(remaining)}`,
  ].filter(Boolean);
  return (
    <article
      className={styles.operation}
      data-status={operation.status}
      aria-label={operation.name}
    >
      <span className={styles.icon} aria-hidden="true">
        <Icon name={operation.icon ?? 'upload'} />
      </span>
      <div className={styles.body}>
        <div className={styles.heading}>
          <strong>{operation.name}</strong>
          <StatusBadge tone={tone}>{label}</StatusBadge>
        </div>
        {operation.detail && (
          <p className={styles.detail}>{operation.detail}</p>
        )}
        {active && (
          <div className={styles.bar}>
            <progress
              aria-label={`Progreso de ${operation.name}`}
              max={100}
              value={percent}
            />
            <span>
              {percent === undefined ? 'Procesando…' : `${percent} %`}
            </span>
          </div>
        )}
        {facts.length > 0 && (
          <p className={styles.facts}>{facts.join(' · ')}</p>
        )}
        {stale && operation.updatedAt !== undefined && (
          <p className={styles.stale} role="status">
            Sin noticias del servidor: última actualización{' '}
            {relativeAge(now - operation.updatedAt)}.
          </p>
        )}
        {operation.error && (
          <p className={styles.error} role="alert">
            {operation.error}
          </p>
        )}
        {operation.result && (
          <p className={styles.result}>{operation.result}</p>
        )}
        {operation.actions && (
          <div className={styles.actions}>{operation.actions}</div>
        )}
      </div>
    </article>
  );
}

/** Compact "Transferencias y operaciones" list. */
export function OperationList({
  operations,
  title = 'Transferencias y operaciones',
  now,
  actions,
}: {
  operations: readonly Operation[];
  title?: string;
  now?: number;
  actions?: ReactNode;
}) {
  if (!operations.length) return null;
  return (
    <section className={styles.list} aria-label={title}>
      <header className={styles.listHeader}>
        <h2>{title}</h2>
        {actions}
      </header>
      <ul>
        {operations.map((operation) => (
          <li key={operation.id}>
            <OperationProgress operation={operation} now={now} />
          </li>
        ))}
      </ul>
    </section>
  );
}

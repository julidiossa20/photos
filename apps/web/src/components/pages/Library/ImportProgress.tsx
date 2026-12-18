import type { TakeoutJob } from '@photos/shared';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import styles from './LibraryUpload.module.css';

export const jobStatus = {
  running: 'Importando',
  finished: 'Importación completa',
  failed: 'Importación con errores',
  cancelled: 'Importación cancelada',
  interrupted: 'Importación interrumpida',
} satisfies Record<TakeoutJob['status'], string>;
export const sourceNames = {
  folder: 'Carpeta',
  archive: 'ZIP',
  inbox: 'Bandeja',
};
export const resultLabels = {
  conserved: 'Originales incorporados',
  verified: 'Originales existentes verificados',
  incompatible: 'Formatos incompatibles',
  auxiliary: 'Archivos auxiliares',
  damaged: 'Archivos dañados',
  pending: 'Pendientes',
  cancelled: 'Cancelados',
} as const;

export function ImportProgress({
  current,
  cancelling,
  busy,
  running,
  storageReady,
  onBack,
  onRecover,
}: {
  current: TakeoutJob;
  cancelling: boolean;
  busy: boolean;
  running: boolean;
  storageReady: boolean;
  onBack(): void;
  onRecover(id: string, action: 'cancel' | 'retry'): void;
}) {
  const selectedRunning = current.status === 'running';
  return (
    <div className={styles.job}>
      <Feedback>
        {sourceNames[current.kind]} ·{' '}
        {cancelling ? 'Cancelación solicitada' : jobStatus[current.status]}
        {current.total > 0 && ` · ${current.total} entradas inventariadas`}
        {cancelling && '. Se conservan los archivos ya importados.'}
      </Feedback>
      {selectedRunning &&
        current.total > 0 &&
        current.results?.pending != null && (
          <progress
            aria-label="Entradas revisadas"
            max={current.total}
            value={Math.max(0, current.total - current.results.pending)}
          />
        )}
      {current.results && (
        <ul>
          {Object.entries(current.results)
            .filter(([, count]) => count > 0)
            .map(([result, count]) => (
              <li key={result}>
                {resultLabels[result as keyof typeof resultLabels]} · {count}
              </li>
            ))}
        </ul>
      )}
      {!selectedRunning && (
        <Button variant="secondary" onClick={onBack}>
          Volver al origen
        </Button>
      )}
      {current.status !== 'finished' && storageReady && (
        <div className={styles.actions}>
          {selectedRunning ? (
            <Button
              type="button"
              variant="secondary"
              disabled={busy || cancelling}
              onClick={() => onRecover(current.id, 'cancel')}
            >
              Cancelar importación
            </Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              disabled={busy || running}
              onClick={() => onRecover(current.id, 'retry')}
            >
              Reintentar importación
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

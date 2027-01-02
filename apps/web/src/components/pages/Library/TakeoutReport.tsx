import type { TakeoutEntries, TakeoutJob } from '@photos/shared';
import { canManageLibrary } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { resultLabels } from './ImportProgress';
import styles from './LibraryUpload.module.css';

const entryStatus = {
  pending: 'Pendiente',
  finished: 'Conservado',
  failed: 'Con errores',
} as const;
function describeEntry(entry: {
  status: 'pending' | 'finished' | 'failed';
  entryKind?: 'media' | 'auxiliary' | 'incompatible' | 'damaged' | 'cancelled';
  result?: string;
}) {
  if (entry.entryKind === 'auxiliary') return 'Archivo auxiliar';
  if (entry.entryKind === 'incompatible') return 'Formato incompatible';
  if (entry.entryKind === 'damaged') return 'Archivo dañado';
  if (entry.entryKind === 'cancelled') return 'Cancelado';
  if (entry.result === 'verified') return 'Original existente verificado';
  if (entry.result === 'conserved') return 'Original conservado';
  return entryStatus[entry.status];
}

export function TakeoutReport({
  job,
  reportError,
  entries,
  entryOffset,
  busy,
  moreEntries,
  downloading,
  downloadReport,
}: {
  job: TakeoutJob;
  reportError: string;
  entries: TakeoutEntries['items'];
  entryOffset?: number | null;
  busy: boolean;
  moreEntries: () => Promise<void>;
  downloading: boolean;
  downloadReport: () => Promise<void>;
}) {
  return (
    <div className={styles.report}>
      <h3>Resultado de la importación</h3>
      <p>
        {job.completed} conservados · {job.failed} con errores · {job.total}{' '}
        entradas inventariadas
      </p>
      {job.results && (
        <ul>
          {Object.entries(job.results)
            .filter(([, count]) => count > 0)
            .map(([result, count]) => (
              <li key={result}>
                {resultLabels[result as keyof typeof resultLabels]} · {count}
              </li>
            ))}
        </ul>
      )}
      {job.preparationExpiresAt &&
        job.status !== 'finished' &&
        job.status !== 'cancelled' && (
          <p>
            Preparación recuperable hasta{' '}
            {new Intl.DateTimeFormat('es', {
              dateStyle: 'medium',
              timeStyle: 'short',
            }).format(new Date(job.preparationExpiresAt))}
            . No se eliminarán automáticamente insumos que puedan ser la única
            copia disponible.
          </p>
        )}
      {reportError && <Feedback error>{reportError}</Feedback>}
      {entries.length > 0 && (
        <ul className={styles.entries}>
          {entries.map((entry) => (
            <li key={`${entry.part}:${entry.path}`} className={styles.entryRow}>
              <span>
                <strong>{describeEntry(entry)}</strong>
                {entry.errorCode?.startsWith('IMPORT_DESTINATION_')
                  ? ' · Pendiente de organizar'
                  : entry.errorCode && ` · ${entry.errorCode}`}
              </span>
              <span className={styles.entryPath} title={entry.path}>
                {entry.path}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.actions}>
        {entryOffset !== undefined && entryOffset !== null && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => void moreEntries()}
          >
            Mostrar más entradas
          </Button>
        )}
        {canManageLibrary() && (
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={downloading}
              onClick={() => void downloadReport()}
            >
              {downloading ? 'Preparando informe…' : 'Descargar informe JSON'}
            </Button>
            <ButtonLink
              variant="secondary"
              to={`/library?import=${encodeURIComponent(job.id)}`}
            >
              Organizar esta importación
            </ButtonLink>
          </>
        )}
      </div>
    </div>
  );
}

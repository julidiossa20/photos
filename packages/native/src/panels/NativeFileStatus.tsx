import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { formatBytes } from '@photos/ui/OperationProgress';
import styles from './Panels.module.css';
import type { useNativeFile } from './useNativeFile';

/** Progress, error and "Abrir" after a native download. */
export function NativeFileStatus({
  file,
}: {
  file: ReturnType<typeof useNativeFile>;
}) {
  const { progress, busy, error, saved } = file;
  if (!busy && !error && !saved) return null;
  return (
    <div className={styles.summary} aria-live="polite">
      {busy && (
        <>
          <progress
            aria-label="Progreso de la descarga"
            max={progress?.total || undefined}
            value={progress?.total ? progress.bytes : undefined}
          />
          <p className={styles.facts}>
            {progress?.total
              ? `${formatBytes(progress.bytes)} de ${formatBytes(progress.total)}`
              : 'Preparando…'}
          </p>
        </>
      )}
      {error && <Feedback error>{error}</Feedback>}
      {saved && !busy && (
        <div className={styles.row}>
          <span>Guardado en Descargas.</span>
          <Button variant="secondary" onClick={() => void file.open()}>
            Abrir
          </Button>
        </div>
      )}
    </div>
  );
}

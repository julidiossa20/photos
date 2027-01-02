import type {
  MediaMaintenance as MaintenanceSummary,
  ProcessingFailure,
} from '@photos/shared';
import { OperationProgress } from '@photos/ui/OperationProgress';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './MediaMaintenance.module.css';

export const processingFailureLabels: Record<ProcessingFailure, string> = {
  unsupported: 'Formato o códec no compatible',
  corrupt: 'Archivo dañado o incompleto',
  timeout: 'El procesamiento tardó demasiado',
  space: 'Sin espacio en el almacenamiento',
  permission: 'Sin permiso sobre el almacenamiento',
  storage: 'Almacenamiento no disponible',
  playback: 'Sin copia reproducible del vídeo',
  unknown: 'Error no identificado',
};

function pause(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, milliseconds);
    signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

export function MediaMaintenance() {
  const [summary, setSummary] = useState<MaintenanceSummary>();
  const [checkedAt, setCheckedAt] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [task, setTask] = useState<'retry' | 'scan'>();
  const [result, setResult] = useState<{ message: string; error: boolean }>();
  const [progress, setProgress] = useState<{
    checked: number;
    requeued: number;
    updatedAt: number;
  }>();
  const work = useRef<AbortController>(undefined);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh replaces the request.
  useEffect(() => {
    const active = new AbortController();
    void api.mediaMaintenance(active.signal).then(
      (value) => {
        if (active.signal.aborted) return;
        setSummary(value);
        setCheckedAt(Date.now());
        setLoadError('');
      },
      (failure) => {
        if (!active.signal.aborted) setLoadError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, [refresh]);
  useEffect(() => () => work.current?.abort(), []);
  const queued = summary ? summary.pending + summary.running : 0;
  // While derivatives are regenerating, refresh the real queue counts.
  useEffect(() => {
    if (!queued || task) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setRefresh((value) => value + 1);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [queued, task]);

  async function run(
    kind: 'retry' | 'scan',
    operation: (signal: AbortSignal) => Promise<string>,
  ) {
    if (work.current) return;
    const active = new AbortController();
    work.current = active;
    setTask(kind);
    setResult(undefined);
    try {
      const message = await operation(active.signal);
      if (!active.signal.aborted) setResult({ message, error: false });
    } catch (failure) {
      if (!active.signal.aborted)
        setResult({ message: errorMessage(failure), error: true });
    } finally {
      if (work.current === active) work.current = undefined;
      if (!active.signal.aborted) {
        setTask(undefined);
        setRefresh((value) => value + 1);
      }
    }
  }

  function retry(ids?: string[]) {
    void run('retry', async (signal) => {
      const { count } = await api.retryFailedMedia(ids, signal);
      return count
        ? `${count === 1 ? 'Un archivo vuelve' : `${count} archivos vuelven`} a la cola de procesamiento.`
        : 'No había archivos con fallos que reintentar.';
    });
  }

  function scan() {
    setProgress({ checked: 0, requeued: 0, updatedAt: Date.now() });
    void run('scan', async (signal) => {
      let after: string | undefined;
      let checked = 0;
      let requeued = 0;
      do {
        const page = await api.scanDerivatives(after, signal);
        checked += page.checked;
        requeued += page.requeued;
        setProgress({ checked, requeued, updatedAt: Date.now() });
        after = page.next ?? undefined;
        if (after) await pause(500, signal);
      } while (after);
      return requeued
        ? `Revisión terminada. Se regenerarán ${requeued} vistas previas que faltaban.`
        : 'Revisión terminada. No falta ninguna vista previa.';
    });
  }

  function stop() {
    work.current?.abort();
    work.current = undefined;
    setTask(undefined);
    setResult({
      message: 'Revisión detenida. Puedes reanudarla cuando quieras.',
      error: false,
    });
    setRefresh((value) => value + 1);
  }

  return (
    <Panel>
      <div className={styles.maintenance}>
        <h2>Mantenimiento multimedia</h2>
        <p>
          Comprueba las miniaturas y vistas previas y vuelve a generarlas cuando
          falten o fallen. Los originales no se modifican.
        </p>
        {loadError && (
          <Feedback error>
            {loadError}{' '}
            <Button
              type="button"
              variant="subtle"
              onClick={() => {
                setLoadError('');
                setRefresh((value) => value + 1);
              }}
            >
              Reintentar
            </Button>
          </Feedback>
        )}
        {!summary && !loadError && <p>Consultando el procesamiento…</p>}
        {summary && (
          <>
            <dl className={styles.counts}>
              <div>
                <dt>Procesados</dt>
                <dd>{summary.ready}</dd>
              </div>
              <div>
                <dt>En cola</dt>
                <dd>{summary.pending}</dd>
              </div>
              <div>
                <dt>Procesando</dt>
                <dd>{summary.running}</dd>
              </div>
              <div>
                <dt>Con fallos</dt>
                <dd>{summary.failed}</dd>
              </div>
              <div>
                <dt>Vídeos sin copia reproducible</dt>
                <dd>{summary.withoutPlayback}</dd>
              </div>
            </dl>
            <div className={styles.actions}>
              <Button
                type="button"
                disabled={Boolean(task) || !summary.failed}
                onClick={() => retry()}
              >
                Reintentar todos los fallidos
              </Button>
              {task === 'scan' ? (
                <Button type="button" variant="secondary" onClick={stop}>
                  Detener revisión
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={Boolean(task)}
                  onClick={scan}
                >
                  Buscar vistas previas que faltan
                </Button>
              )}
            </div>
            {task === 'scan' && progress && (
              <OperationProgress
                operation={{
                  id: 'derivative-scan',
                  name: 'Revisión de vistas previas',
                  icon: 'search',
                  status: 'running',
                  detail: `Revisados ${progress.checked} archivos. En regeneración: ${progress.requeued}.`,
                  updatedAt: progress.updatedAt,
                }}
              />
            )}
            {!task && queued > 0 && (
              <OperationProgress
                operation={{
                  id: 'derivative-queue',
                  name: 'Generación de miniaturas y vistas previas',
                  icon: 'photos',
                  status: summary.running ? 'running' : 'queued',
                  detail: `${summary.pending} en cola · ${summary.running} procesando. Se actualiza cada 10 segundos.`,
                  updatedAt: checkedAt,
                }}
                staleAfterMs={30_000}
              />
            )}
            {summary.failures.length > 0 && (
              <>
                <h3>Archivos con fallos</h3>
                <ul className={styles.failures}>
                  {summary.failures.map((item) => (
                    <li key={item.id}>
                      <Link to={`/library/${item.id}`}>{item.name}</Link>
                      <span className={styles.reason}>
                        {processingFailureLabels[item.error ?? 'unknown']}
                      </span>
                      <Button
                        type="button"
                        variant="subtle"
                        disabled={Boolean(task)}
                        aria-label={`Reintentar ${item.name}`}
                        onClick={() => retry([item.id])}
                      >
                        Reintentar
                      </Button>
                    </li>
                  ))}
                </ul>
                {summary.failed > summary.failures.length && (
                  <p>
                    Se muestran los primeros {summary.failures.length} de{' '}
                    {summary.failed}.
                  </p>
                )}
              </>
            )}
          </>
        )}
        {result && <Feedback error={result.error}>{result.message}</Feedback>}
      </div>
    </Panel>
  );
}

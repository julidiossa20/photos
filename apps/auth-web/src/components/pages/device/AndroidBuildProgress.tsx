import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { Icon } from '@photos/ui/Icon';
import { StatusBadge, type StatusTone } from '@photos/ui/StatusBadge';
import { useEffect, useState } from 'react';
import {
  type AndroidBuildJob,
  activeJob,
  buildStages,
  formatElapsed,
  jobStages,
  stageLabels,
} from './androidBuilder';

const chips: Record<
  AndroidBuildJob['status'],
  { tone: StatusTone; label: string }
> = {
  queued: { tone: 'warning', label: 'En espera' },
  claimed: { tone: 'info', label: 'En curso' },
  running: { tone: 'info', label: 'En curso' },
  published: { tone: 'success', label: 'Publicada' },
  failed: { tone: 'danger', label: 'Fallida' },
  cancelled: { tone: 'neutral', label: 'Cancelada' },
};

export const jobChip = (job: AndroidBuildJob) => chips[job.status];

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

/** Card with the stages of a build job: progress, time, cancel and logs. */
export function AndroidBuildProgress({
  job,
  cancel,
  retry,
  readLog,
}: {
  job: AndroidBuildJob;
  cancel(): Promise<void>;
  retry(): Promise<void>;
  readLog(): Promise<string>;
}) {
  const running = activeJob(job);
  const now = useNow(running);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string>();
  const [logProblem, setLogProblem] = useState('');
  const { stages, completed, percent } = jobStages(job);
  const chip = chips[job.status];
  const started = Date.parse(job.startedAt ?? job.createdAt);
  const ended = job.finishedAt ? Date.parse(job.finishedAt) : now;
  const waiting = job.status === 'queued';

  async function act(work: () => Promise<void>) {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  }

  async function showLog() {
    setLogProblem('');
    try {
      setLog(await readLog());
    } catch {
      setLogProblem('No hay registros disponibles para esta generación.');
    }
  }

  return (
    <section
      className="auth-android-job"
      aria-label="Generando aplicación Android"
    >
      <header>
        <h3>
          {running ? 'Generando aplicación Android' : 'Última generación'}
        </h3>
        <StatusBadge tone={chip.tone}>{chip.label}</StatusBadge>
      </header>
      {waiting && (
        <p className="auth-android-hint">
          Esperando al equipo de compilación. Empezará en cuanto el ordenador
          esté encendido y el asistente abierto.
        </p>
      )}
      <ol className="auth-android-stages">
        {stages.map(({ stage, label, state }) => (
          <li key={stage} data-state={state}>
            <span className="auth-android-stage-mark" aria-hidden="true">
              {state === 'done' ? (
                <Icon name="check" />
              ) : state === 'failed' ? (
                <Icon name="close" />
              ) : null}
            </span>
            <span>{label}</span>
            <span className="sr-only">
              {state === 'done'
                ? ' (completada)'
                : state === 'current'
                  ? ' (en curso)'
                  : state === 'failed'
                    ? ' (fallida)'
                    : ''}
            </span>
          </li>
        ))}
      </ol>
      {running && (
        <div
          className="auth-android-bar"
          role="progressbar"
          aria-label="Progreso de la generación"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
          aria-valuetext={
            percent === null ? 'En curso' : `${percent} por ciento`
          }
          data-indeterminate={percent === null ? 'true' : undefined}
        >
          <span
            className="auth-android-bar-fill"
            style={percent === null ? undefined : { width: `${percent}%` }}
          />
        </div>
      )}
      <p className="auth-android-hint">
        {completed} de {buildStages.length} completadas ·{' '}
        {formatElapsed(ended - started)}
        {running && job.message ? ` · ${job.message}` : ''}
      </p>
      {job.notice && (
        <p className="auth-android-notice" role="status">
          <Icon name="info" /> {job.notice}
        </p>
      )}
      {job.status === 'failed' && (
        <Feedback error>
          Falló en «{job.stage ? stageLabels[job.stage] : 'la preparación'}»:{' '}
          {job.error ?? 'error desconocido.'} La versión publicada no ha
          cambiado.
        </Feedback>
      )}
      {job.status === 'published' && (
        <Feedback>
          Versión {job.versionName ?? ''} generada y publicada correctamente.
        </Feedback>
      )}
      {job.status === 'cancelled' && (
        <Feedback>
          Generación cancelada. La versión publicada no ha cambiado.
        </Feedback>
      )}
      <div className="auth-android-actions">
        {running && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void act(cancel)}
          >
            Cancelar
          </Button>
        )}
        {(job.status === 'failed' || job.status === 'cancelled') && (
          <Button disabled={busy} onClick={() => void act(retry)}>
            Reintentar
          </Button>
        )}
        {job.logAvailable && (
          <Button variant="subtle" onClick={() => void showLog()}>
            Consultar registros
          </Button>
        )}
      </div>
      {logProblem && <Feedback error>{logProblem}</Feedback>}
      {log !== undefined && (
        <pre className="auth-android-log" title="Registros de la generación">
          {log || 'El registro está vacío.'}
        </pre>
      )}
    </section>
  );
}

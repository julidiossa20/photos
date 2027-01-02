import { organizationNeeds, type ReviewSummary } from '@photos/shared';
import { useEffect, useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, canManageLibrary, errorMessage } from '../../../services/api';
import { Suggestions } from './Suggestions';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Icon, type IconName } from '../../core/Icon';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
import { PhotoGroupsPanel } from './PhotoGroupsPanel';
import styles from './ReviewCenter.module.css';
import { needLabels, reviewLabels } from './review-labels';

const needs: Record<
  (typeof organizationNeeds)[number],
  { icon: IconName; description: string }
> = {
  album: { icon: 'albums', description: 'Añade archivos a un álbum.' },
  capture: {
    icon: 'calendar',
    description: 'Indica el año, mes o día que conozcas.',
  },
  tags: {
    icon: 'tag',
    description: 'Asigna etiquetas para encontrarlos después.',
  },
  location: { icon: 'pin', description: 'Añade un lugar cuando lo conozcas.' },
};
const formatCount = new Intl.NumberFormat('es');
const formatProgress = new Intl.NumberFormat('es', {
  style: 'percent',
  maximumFractionDigits: 1,
});
function ReviewCategory({
  title,
  description,
  count,
  icon,
  to,
}: {
  title: string;
  description: string;
  count: number;
  icon: IconName;
  to: string;
}) {
  const formatted = formatCount.format(count);
  return (
    <li>
      <Link
        to={to}
        aria-label={`${title} (${formatted})`}
        className={styles.row}
      >
        <span className={styles.categoryIcon}>
          <Icon name={icon} />
        </span>
        <span className={styles.categoryText}>
          <strong>{title}</strong>
          <span>{description}</span>
        </span>
        <span className={styles.count}>{formatted}</span>
        <Icon name="next" />
      </Link>
    </li>
  );
}

export function ReviewCenter() {
  const [summary, setSummary] = useState<ReviewSummary>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const navigate = useNavigate();
  const progressId = useId();
  const { pending, reviewed, deferred } = summary?.states ?? {
    pending: 0,
    reviewed: 0,
    deferred: 0,
  };
  const total = pending + reviewed + deferred;
  const count = `${formatCount.format(reviewed)} de ${formatCount.format(total)} archivos revisados`;
  const percent = formatProgress.format(
    total ? Math.floor((reviewed * 1000) / total) / 1000 : 0,
  );
  const reviewHint = pending
    ? 'Retoma la revisión desde el último archivo pendiente.'
    : total === 0
      ? 'Tu biblioteca está vacía.'
      : reviewed === total
        ? 'Todos los archivos activos están revisados.'
        : 'Puedes recuperar los archivos omitidos desde Omitidos.';

  // biome-ignore lint/correctness/useExhaustiveDependencies: retry starts a fresh request.
  useEffect(() => {
    let active: AbortController | undefined;
    function load() {
      active?.abort();
      const request = new AbortController();
      active = request;
      void api.reviewSummary(request.signal).then(
        (value) => {
          if (request.signal.aborted) return;
          setSummary(value);
          setError('');
        },
        (failure) => {
          if (!request.signal.aborted) setError(errorMessage(failure));
        },
      );
    }
    load();
    window.addEventListener('focus', load);
    return () => {
      active?.abort();
      window.removeEventListener('focus', load);
    };
  }, [attempt]);

  async function resume() {
    setBusy(true);
    try {
      const { id } = await api.nextReview();
      if (id) navigate(`/library/${id}?queue=1`);
      else setAttempt((value) => value + 1);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.center}>
      <PageHeading
        title="Centro de organización"
        actions={
          <>
            <HelpLink article="organize" topic="Organizar" />
            {canManageLibrary() && (
              <ButtonLink variant="secondary" to="/library/presentations">
                Presentaciones
              </ButtonLink>
            )}
          </>
        }
      />
      {error && (
        <Feedback error>
          {error}{' '}
          <Button variant="secondary" onClick={() => setAttempt(attempt + 1)}>
            Reintentar
          </Button>
        </Feedback>
      )}
      {!summary && !error && <p role="status">Consultando la biblioteca…</p>}

      {summary && (
        <>
          <Panel className={styles.overview}>
            <div className={styles.action}>
              <div>
                <h2>Revisión de la biblioteca</h2>
                <p>{reviewHint}</p>
              </div>
              <Button
                disabled={busy || !pending}
                aria-busy={busy}
                onClick={() => void resume()}
              >
                {busy ? 'Abriendo…' : 'Continuar organizando'}
              </Button>
            </div>
            <div className={styles.progress}>
              <div className={styles.progressText}>
                <span id={progressId}>{count}</span>
                <strong aria-hidden="true">{percent}</strong>
              </div>
              <progress
                className={styles.progressBar}
                max={total || 1}
                value={reviewed}
                aria-labelledby={progressId}
                aria-valuetext={percent}
              />
            </div>
            <div className={styles.statusLinks}>
              <ButtonLink variant="subtle" to="/library?review=reviewed">
                <Icon name="check" /> Revisados ({formatCount.format(reviewed)})
              </ButtonLink>
              <ButtonLink variant="subtle" to="/library?review=deferred">
                <Icon name="clock" /> Omitidos ({formatCount.format(deferred)})
              </ButtonLink>
            </div>
          </Panel>
          <div className={styles.sections}>
            <Panel className={styles.categoryPanel}>
              <h2>Qué quieres organizar</h2>
              <ul className={styles.categories}>
                <ReviewCategory
                  title={reviewLabels.pending}
                  description="Revisa fotos y vídeos a tu ritmo."
                  count={pending}
                  icon="photos"
                  to="/library?review=pending"
                />
                {organizationNeeds.map((need) => (
                  <ReviewCategory
                    key={need}
                    title={needLabels[need]}
                    {...needs[need]}
                    count={summary.needs[need]}
                    to={`/library?need=${need}`}
                  />
                ))}
              </ul>
            </Panel>
            {canManageLibrary() && <Suggestions />}
          </div>
        </>
      )}
      <PhotoGroupsPanel />
    </div>
  );
}

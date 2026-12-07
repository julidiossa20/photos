import {
  type MediaSearch,
  organizationNeeds,
  type ReviewSummary,
} from '@photos/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Icon, type IconName } from '../../core/Icon';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import styles from './ReviewCenter.module.css';

export const needLabels = {
  album: 'Sin álbum',
  capture: 'Sin fecha de captura',
  tags: 'Sin etiquetas',
  location: 'Sin ubicación',
};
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
export const reviewLabels = {
  pending: 'Pendientes de revisar',
  reviewed: 'Revisados',
  deferred: 'Omitidos',
};

export function reviewTitle(search: MediaSearch) {
  return search.need
    ? needLabels[search.need]
    : search.review
      ? reviewLabels[search.review]
      : undefined;
}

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
  const formatted = count.toLocaleString('es');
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
      <PageHeading title="Organizar" />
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
                <p>
                  {summary.states.pending
                    ? 'Retoma la revisión desde el último archivo pendiente.'
                    : 'No hay archivos pendientes de revisar.'}
                </p>
              </div>
              <Button
                disabled={busy || !summary.states.pending}
                aria-busy={busy}
                onClick={() => void resume()}
              >
                {busy ? 'Abriendo…' : 'Continuar organizando'}
              </Button>
            </div>
            <div className={styles.progress}>
              <ButtonLink variant="subtle" to="/library?review=reviewed">
                <Icon name="check" /> Revisados (
                {summary.states.reviewed.toLocaleString('es')})
              </ButtonLink>
              <ButtonLink variant="subtle" to="/library?review=deferred">
                <Icon name="clock" /> Omitidos (
                {summary.states.deferred.toLocaleString('es')})
              </ButtonLink>
            </div>
          </Panel>
          <Panel className={styles.categoryPanel}>
            <h2>Qué quieres organizar</h2>
            <ul className={styles.categories}>
              <ReviewCategory
                title={reviewLabels.pending}
                description="Revisa fotos y vídeos a tu ritmo."
                count={summary.states.pending}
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
        </>
      )}
    </div>
  );
}

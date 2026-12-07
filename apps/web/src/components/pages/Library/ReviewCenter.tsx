import {
  type MediaSearch,
  organizationNeeds,
  type ReviewSummary,
} from '@photos/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import styles from './ReviewCenter.module.css';

export const needLabels = {
  album: 'Sin álbum',
  capture: 'Sin fecha de captura',
  tags: 'Sin etiquetas',
  location: 'Sin ubicación',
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
    <>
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
        <Panel>
          <Button
            disabled={busy || !summary.states.pending}
            onClick={() => void resume()}
          >
            Continuar organizando
          </Button>
          {summary.states.pending === 0 && (
            <p>No hay archivos pendientes de revisar.</p>
          )}
          <div className={styles.progress}>
            <Link to="/library?review=reviewed">
              Revisados ({summary.states.reviewed})
            </Link>
            <Link to="/library?review=deferred">
              Omitidos ({summary.states.deferred})
            </Link>
          </div>
          <ul className={styles.categories}>
            <li>
              <Link to="/library?review=pending">
                Pendientes de revisar ({summary.states.pending})
              </Link>
            </li>
            {organizationNeeds.map((need) => (
              <li key={need}>
                <Link to={`/library?need=${need}`}>
                  {needLabels[need]} ({summary.needs[need]})
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

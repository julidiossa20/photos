import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
import { FamilyPreview } from './FamilyPreview';
import styles from './LibraryUpload.module.css';

const label = {
  pending: 'Pendiente',
  published: 'Aprobada',
  rejected: 'Rechazada',
  resolved: 'Resuelta',
};
type Contributions = Awaited<ReturnType<typeof api.myFamilyContributions>>;
type Removals = Awaited<ReturnType<typeof api.myRemovals>>;

export default function FamilyLibraryPage() {
  const [contributions, setContributions] = useState<Contributions>();
  const [removals, setRemovals] = useState<Removals>();
  const [section, setSection] = useState<'contributions' | 'removals'>(
    'contributions',
  );
  const [filter, setFilter] = useState<'all' | 'pending' | 'resolved'>('all');
  const [error, setError] = useState('');
  useEffect(() => {
    const active = new AbortController();
    void Promise.all([
      api.myFamilyContributions(undefined, active.signal),
      api.myRemovals(active.signal),
    ]).then(
      ([photos, requests]) => {
        if (active.signal.aborted) return;
        setContributions(photos);
        setRemovals(requests);
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, []);
  const matches = (state: string) =>
    filter === 'all' || (state === 'pending') === (filter === 'pending');
  return (
    <div className={styles.management}>
      <PageHeading
        title="Mis aportaciones y solicitudes"
        actions={<HelpLink article="family" topic="la biblioteca familiar" />}
      />
      {error && <Feedback error>{error}</Feedback>}
      {!contributions && !error && <Feedback>Cargando actividad…</Feedback>}
      <div className={styles.actions}>
        <Button
          variant="secondary"
          aria-pressed={section === 'contributions'}
          onClick={() => setSection('contributions')}
        >
          Mis aportaciones
        </Button>
        <Button
          variant="secondary"
          aria-pressed={section === 'removals'}
          onClick={() => setSection('removals')}
        >
          Mis solicitudes de eliminación
        </Button>
      </div>
      <label className={styles.statusFilter}>
        Estado
        <select
          value={filter}
          onChange={(event) => {
            const value = event.currentTarget.value;
            setFilter(
              value === 'pending' || value === 'resolved' ? value : 'all',
            );
          }}
        >
          <option value="all">Todos</option>
          <option value="pending">Pendientes</option>
          <option value="resolved">Resueltas</option>
        </select>
      </label>
      {section === 'contributions' && contributions && (
        <Panel>
          <h2>Mis aportaciones</h2>
          {!contributions.items.some(({ state }) => matches(state)) && (
            <p>No hay aportaciones con este estado.</p>
          )}
          <ul className={styles.photoCards}>
            {contributions.items
              .filter(({ state }) => matches(state))
              .map(({ id, title, state, kind, ready, submittedAt }) => (
                <li key={id}>
                  {kind && ready && (
                    <FamilyPreview
                      title={title}
                      kind={kind}
                      thumbnail={api.familyPreview(
                        'my-contributions',
                        id,
                        'thumbnail',
                      )}
                      preview={api.familyPreview('my-contributions', id, kind)}
                    />
                  )}
                  <strong>{title}</strong>
                  <time dateTime={submittedAt}>
                    {new Date(submittedAt).toLocaleDateString('es')}
                  </time>
                  <span>{label[state]}</span>
                </li>
              ))}
          </ul>
          {contributions.next && (
            <Button
              onClick={() => {
                void api
                  .myFamilyContributions(contributions.next ?? undefined)
                  .then(
                    (page) => {
                      setContributions({
                        items: [...contributions.items, ...page.items],
                        next: page.next,
                      });
                      setError('');
                    },
                    (failure) => setError(errorMessage(failure)),
                  );
              }}
            >
              Ver más aportaciones
            </Button>
          )}
        </Panel>
      )}
      {section === 'removals' && removals && (
        <Panel>
          <h2>Mis solicitudes de eliminación</h2>
          <p>
            Mientras se revisa una solicitud, el recuerdo queda oculto para ti
            en la galería.
          </p>
          {!removals.some(({ state }) => matches(state)) && (
            <p>No hay solicitudes con este estado.</p>
          )}
          <ul className={styles.photoCards}>
            {removals
              .filter(({ state }) => matches(state))
              .map(({ id, title, state, hidden, kind, requestedAt }) => (
                <li key={id}>
                  {kind && (
                    <FamilyPreview
                      title={title}
                      kind={kind}
                      thumbnail={api.familyPreview(
                        'my-removals',
                        id,
                        'thumbnail',
                      )}
                      preview={api.familyPreview('my-removals', id, kind)}
                    />
                  )}
                  <strong>{title}</strong>
                  <time dateTime={requestedAt}>
                    {new Date(requestedAt).toLocaleDateString('es')}
                  </time>
                  <span>
                    {label[state]}
                    {hidden && ' · Oculta para ti'}
                  </span>
                </li>
              ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

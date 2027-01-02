import { useEffect, useId, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import { Tabs } from '../../core/Tabs';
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
const activityTabs = [
  'Mis aportaciones',
  'Mis solicitudes de eliminación',
] as const;
type ActivityTab = (typeof activityTabs)[number];

export default function FamilyLibraryPage() {
  const tabsId = useId();
  const [contributions, setContributions] = useState<Contributions>();
  const [removals, setRemovals] = useState<Removals>();
  const [section, setSection] = useState<ActivityTab>(activityTabs[0]);
  const [filter, setFilter] = useState<'all' | 'pending' | 'resolved'>('all');
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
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
  const showingContributions = section === activityTabs[0];
  const visibleContributions = contributions?.items.filter(({ state }) =>
    matches(state),
  );
  const visibleRemovals = removals?.filter(({ state }) => matches(state));

  async function loadMore() {
    if (!contributions?.next || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await api.myFamilyContributions(contributions.next);
      setContributions({
        items: [...contributions.items, ...page.items],
        next: page.next,
      });
      setError('');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className={`${styles.management} ${styles.familyActivity}`}>
      <PageHeading
        title="Mis aportaciones y solicitudes"
        actions={<HelpLink article="family" topic="la biblioteca familiar" />}
      />
      {error && <Feedback error>{error}</Feedback>}
      {!contributions && !error && <Feedback>Cargando actividad…</Feedback>}
      <Tabs<ActivityTab>
        items={activityTabs}
        selected={section}
        onChange={setSection}
        id={tabsId}
        label="Actividad familiar"
      />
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
      <div
        role="tabpanel"
        id={`${tabsId}-panel`}
        aria-labelledby={`${tabsId}-${activityTabs.indexOf(section)}`}
      >
        {showingContributions && visibleContributions && (
          <Panel>
            {visibleContributions.length === 0 ? (
              <Feedback>
                {contributions?.next
                  ? 'No hay aportaciones con este estado en la lista cargada.'
                  : 'No hay aportaciones con este estado.'}
              </Feedback>
            ) : (
              <ul className={styles.photoCards}>
                {visibleContributions.map(
                  ({ id, title, state, kind, ready, submittedAt }) => (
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
                          preview={api.familyPreview(
                            'my-contributions',
                            id,
                            kind,
                          )}
                          source={{ collection: 'my-contributions', id }}
                        />
                      )}
                      <strong>{title}</strong>
                      <time dateTime={submittedAt}>
                        {new Date(submittedAt).toLocaleDateString('es')}
                      </time>
                      <span>{label[state]}</span>
                    </li>
                  ),
                )}
              </ul>
            )}
            {contributions?.next && (
              <Button disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore
                  ? 'Cargando aportaciones…'
                  : 'Ver más aportaciones'}
              </Button>
            )}
          </Panel>
        )}
        {!showingContributions && visibleRemovals && (
          <Panel>
            <p>
              Mientras se revisa una solicitud, el recuerdo queda oculto para ti
              en la galería.
            </p>
            {visibleRemovals.length === 0 ? (
              <Feedback>No hay solicitudes con este estado.</Feedback>
            ) : (
              <ul className={styles.photoCards}>
                {visibleRemovals.map(
                  ({ id, title, state, hidden, kind, requestedAt }) => (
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
                          source={{ collection: 'my-removals', id }}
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
                  ),
                )}
              </ul>
            )}
          </Panel>
        )}
      </div>
    </div>
  );
}

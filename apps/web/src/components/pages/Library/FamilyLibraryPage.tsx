import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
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
  return (
    <div className={styles.management}>
      <PageHeading
        title="Mis aportaciones y solicitudes"
        actions={<HelpLink article="family" topic="la biblioteca familiar" />}
      />
      {error && <Feedback error>{error}</Feedback>}
      {!contributions && !error && <Feedback>Cargando actividad…</Feedback>}
      {contributions && (
        <Panel>
          <h2>Mis aportaciones</h2>
          {!contributions.items.length && (
            <p>Todavía no has enviado aportaciones.</p>
          )}
          <ul className={styles.history}>
            {contributions.items.map(({ id, title, state }) => (
              <li key={id}>
                <strong>{title}</strong>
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
      {removals && (
        <Panel>
          <h2>Mis solicitudes de eliminación</h2>
          {!removals.length && <p>Todavía no has solicitado eliminaciones.</p>}
          <ul className={styles.history}>
            {removals.map(({ id, title, state, hidden }) => (
              <li key={id}>
                <strong>{title}</strong>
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

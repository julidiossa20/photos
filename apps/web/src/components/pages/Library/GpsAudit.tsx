import { EmptyState } from '@photos/ui/EmptyState';
import {
  type GpsAuditKind,
  type GpsAuditPage,
  gpsAuditKinds,
} from '@photos/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { MediaImage } from './MediaImage';
import styles from './PlacesPage.module.css';

const labels: Record<GpsAuditKind, string> = {
  located: 'Con ubicación',
  missing: 'Sin ubicación',
  invalid: 'Coordenadas inválidas',
  conflict: 'Fuentes contradictorias',
  manual: 'Ajustadas manualmente',
  pending: 'Nombre del lugar pendiente',
};

function AuditResults({
  status,
  returnTo,
}: {
  status?: GpsAuditKind;
  returnTo: string;
}) {
  const [page, setPage] = useState<GpsAuditPage>();
  const [query, setQuery] = useState<{ after?: string }>({});
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    void api.auditGps(status, query.after, request.signal).then(
      (data) => {
        if (!request.signal.aborted) setPage(data);
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [status, query]);
  return (
    <>
      {error && (
        <Feedback error>
          {error}{' '}
          <Button
            variant="subtle"
            onClick={() => {
              setError('');
              setQuery({ ...query });
            }}
          >
            Reintentar
          </Button>
        </Feedback>
      )}
      {!error && !page && <Feedback>Buscando fotografías…</Feedback>}
      {page?.items.length === 0 && (
        <EmptyState title="No hay fotografías en esta revisión." />
      )}
      <ul className={`${styles.gallery} ${styles.auditGrid}`}>
        {page?.items.map((item) => (
          <li key={item.id}>
            <Link
              to={`/library/${item.id}`}
              state={{
                galleryEntry: true,
                placesReturn: returnTo,
                reviewPanel: 'info',
                ids: page.items.map(({ id }) => id),
              }}
              aria-label={item.title}
            >
              {item.ready && (
                <MediaImage id={item.id} kind="thumbnail" alt="" lazy />
              )}
              {!item.ready && item.title}
            </Link>
            <small>
              {item.statuses.map((kind) => labels[kind]).join(' · ')}
            </small>
          </li>
        ))}
      </ul>
      {(query.after || page?.next) && (
        <div className={styles.toolbar}>
          {query.after && (
            <Button
              variant="subtle"
              onClick={() => {
                setPage(undefined);
                setError('');
                setQuery({});
              }}
            >
              Primera página
            </Button>
          )}
          {page?.next && (
            <Button
              variant="secondary"
              onClick={() => {
                setPage(undefined);
                setError('');
                setQuery({ after: page.next ?? undefined });
              }}
            >
              Página siguiente
            </Button>
          )}
        </div>
      )}
    </>
  );
}

export function GpsAudit({ returnTo }: { returnTo: string }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<GpsAuditKind>();
  return (
    <details
      className={styles.toolPanel}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Revisar coordenadas GPS</summary>
      <p>
        Consulta las ubicaciones guardadas y abre una foto para compararlas.
        Esta revisión no modifica el catálogo.
      </p>
      <label>
        Mostrar fotografías{' '}
        <select
          value={status ?? ''}
          onChange={(event) => {
            const value = event.currentTarget.value;
            setStatus(gpsAuditKinds.find((kind) => kind === value));
          }}
        >
          <option value="">Todas</option>
          {gpsAuditKinds.map((kind) => (
            <option key={kind} value={kind}>
              {labels[kind]}
            </option>
          ))}
        </select>
      </label>
      {open && (
        <AuditResults key={status} status={status} returnTo={returnTo} />
      )}
    </details>
  );
}

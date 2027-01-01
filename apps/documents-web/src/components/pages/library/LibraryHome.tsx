import type {
  DocumentFolder,
  DocumentItem,
  DocumentOrganizeSummary,
  DocumentPage,
} from '@photos/shared';
import { ButtonLink } from '@photos/ui/Button';
import { Icon } from '@photos/ui/Icon';
import { ProgressBar } from '@photos/ui/ProgressBar';
import { Skeleton } from '@photos/ui/Skeleton';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api';
import { ExpiryBadge, expiryDate } from './ExpiryBadge';

type Home = {
  summary?: DocumentOrganizeSummary;
  expiring: DocumentItem[];
  recent: DocumentItem[];
};

const shortcuts = [
  ['favorites', 'Favoritos', 'favorite'],
  ['recent', 'Recientes', 'clock'],
  ['expiring', 'Vencimientos', 'calendar'],
] as const;

/** Start page of Documents: what needs attention first, then the main folders. */
export function LibraryHome({
  folders,
  revision,
}: {
  folders: DocumentFolder[];
  revision: number;
}) {
  const [home, setHome] = useState<Home>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: Mutations reload the start page.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    // Each block fails on its own so one slow query never hides the rest of the page.
    void Promise.all([
      api
        .documents<DocumentOrganizeSummary>('/organize/summary', {}, signal)
        .catch(() => undefined),
      api
        .documents<DocumentPage>('?view=expiring', {}, signal)
        .then((page) => page.items.slice(0, 5))
        .catch(() => []),
      api
        .documents<DocumentPage>('?view=recent', {}, signal)
        .then((page) => page.items.slice(0, 6))
        .catch(() => []),
    ]).then(([summary, expiring, recent]) => {
      if (!signal.aborted) setHome({ summary, expiring, recent });
    });
    return () => controller.abort();
  }, [revision]);
  const roots = folders.filter((folder) => !folder.parentId);
  const summary = home?.summary;
  return (
    <div className="documents-home">
      <section
        className="documents-home-inbox"
        aria-labelledby="documents-inbox-title"
      >
        <span className="documents-home-icon">
          <Icon name="inbox" />
        </span>
        <div>
          <h2 id="documents-inbox-title">Bandeja de entrada</h2>
          {!home ? (
            <Skeleton lines={1} />
          ) : summary ? (
            <>
              <p>
                {summary.counts.pending
                  ? `${summary.counts.pending} documentos esperan revisión.`
                  : 'No tienes documentos pendientes de organizar.'}
              </p>
              <ProgressBar
                value={summary.counts.organized}
                max={summary.total || 1}
                label={`${summary.counts.organized} de ${summary.total} organizados`}
              />
            </>
          ) : (
            <p>No se pudo cargar el progreso ahora mismo.</p>
          )}
        </div>
        <ButtonLink to="/organize">
          {summary?.counts.pending ? 'Organizar ahora' : 'Abrir Organizar'}
        </ButtonLink>
      </section>
      <nav className="documents-home-shortcuts" aria-label="Accesos rápidos">
        {shortcuts.map(([key, title, icon]) => (
          <Link key={key} to={`/?view=${key}`}>
            <Icon name={icon} />
            {title}
          </Link>
        ))}
      </nav>
      {roots.length > 0 && (
        <section aria-labelledby="documents-home-folders">
          <h2 id="documents-home-folders">Carpetas principales</h2>
          <div className="documents-folders">
            {roots.map((folder) => (
              <Link
                className="documents-folder"
                key={folder.id}
                to={`/?folder=${folder.id}`}
              >
                <span className="documents-folder-icon">
                  <Icon name="folder" />
                </span>
                <span>
                  <strong>{folder.name}</strong>
                  <small>
                    {folder.documentCount === undefined
                      ? folder.description
                      : `${folder.documentCount} documentos`}
                  </small>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
      <div className="documents-home-columns">
        <section aria-labelledby="documents-home-expiring">
          <div className="documents-section-title">
            <h2 id="documents-home-expiring">Próximos vencimientos</h2>
            <Link to="/?view=expiring">Ver todos</Link>
          </div>
          {!home ? (
            <Skeleton lines={3} />
          ) : home.expiring.length ? (
            <ul className="documents-home-list">
              {home.expiring.map((item) => (
                <li key={item.id}>
                  <Link to={`/view/${item.id}`}>{item.name}</Link>
                  {item.expiresOn && (
                    <small>
                      {expiryDate(item.expiresOn)}{' '}
                      <ExpiryBadge date={item.expiresOn} />
                    </small>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="documents-muted">
              Ningún documento tiene fecha de vencimiento.
            </p>
          )}
        </section>
        <section aria-labelledby="documents-home-recent">
          <div className="documents-section-title">
            <h2 id="documents-home-recent">Subidos recientemente</h2>
            <Link to="/?view=recent">Ver todos</Link>
          </div>
          {!home ? (
            <Skeleton lines={3} />
          ) : home.recent.length ? (
            <ul className="documents-home-list">
              {home.recent.map((item) => (
                <li key={item.id}>
                  <Link to={`/view/${item.id}`}>{item.name}</Link>
                  <small>
                    {new Date(item.createdAt).toLocaleDateString('es')}
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="documents-muted">Todavía no hay documentos.</p>
          )}
        </section>
      </div>
    </div>
  );
}

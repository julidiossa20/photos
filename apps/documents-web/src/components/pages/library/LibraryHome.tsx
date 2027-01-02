import { isNative } from '@photos/native';
import type {
  DocumentFolder,
  DocumentItem,
  DocumentOrganizeSummary,
  DocumentPage,
} from '@photos/shared';
import { Button, ButtonLink } from '@photos/ui/Button';
import { type ContextAction, ContextMenu } from '@photos/ui/ContextMenu';
import { Icon } from '@photos/ui/Icon';
import { ProgressBar } from '@photos/ui/ProgressBar';
import { Skeleton } from '@photos/ui/Skeleton';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../../api';
import { format, sizeLabel } from '../../../documentLabels';
import { ExpiryBadge, expiryDate } from './ExpiryBadge';

type Home = {
  summary?: DocumentOrganizeSummary;
  /** `undefined` means the block could not be loaded. */
  expiring?: DocumentItem[];
  recent?: DocumentItem[];
};

function BlockError({ retry }: { retry: () => void }) {
  return (
    <div className="documents-block-error" role="alert">
      <p>
        No pudimos cargar esta sección. Tus documentos no se han modificado.
      </p>
      <Button variant="subtle" onClick={retry}>
        Reintentar
      </Button>
    </div>
  );
}

const shortcuts = [
  ['favorites', 'Favoritos', 'favorite'],
  ['recent', 'Recientes', 'clock'],
  ['expiring', 'Vencimientos', 'calendar'],
] as const;

/** "Enero de 2027" for the month in which the document was added. */
export function monthLabel(date: string) {
  const label = new Date(date).toLocaleDateString('es', {
    month: 'long',
    year: 'numeric',
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Consecutive documents grouped by the month they were added, newest first. */
export function groupByMonth(items: DocumentItem[]) {
  const groups: { label: string; items: DocumentItem[] }[] = [];
  for (const item of items) {
    const label = monthLabel(item.createdAt);
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

function RecentRow({ item }: { item: DocumentItem }) {
  const navigate = useNavigate();
  const kind = format(item);
  const actions: ContextAction[] = [
    {
      label: 'Abrir',
      icon: 'eye',
      onSelect: () => navigate(`/view/${item.id}`, { state: { from: '/' } }),
    },
    {
      label: 'Abrir su carpeta',
      icon: 'folder',
      onSelect: () => navigate(`/?folder=${item.folderId}`),
    },
  ];
  // Android downloads from the viewer, where progress and "Abrir" are shown.
  if (item.state === 'published' && !item.trashed && !isNative())
    actions.push({
      label: 'Descargar original',
      icon: 'download',
      onSelect: () => {
        const link = document.createElement('a');
        link.href = api.documentUrl(item.id, 'original');
        link.download = '';
        link.click();
      },
    });
  return (
    <li className="documents-recent-row">
      <span
        className={`documents-recent-icon format-${kind.toLowerCase()}`}
        aria-hidden="true"
      >
        <Icon name={item.mime.startsWith('image/') ? 'photos' : 'document'} />
      </span>
      <Link to={`/view/${item.id}`} state={{ from: '/' }} title={item.name}>
        <strong>{item.name}</strong>
        <small>
          {kind} · {sizeLabel(item.size)}
        </small>
      </Link>
      <ContextMenu label={`Más acciones para ${item.name}`} actions={actions} />
    </li>
  );
}

/** Start page of Documents: what needs attention first, then the main folders. */
export function LibraryHome({
  folders,
  revision,
}: {
  folders: DocumentFolder[];
  revision: number;
}) {
  const [home, setHome] = useState<Home>();
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setHome(undefined);
    setAttempt((value) => value + 1);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: Mutations and retries reload the start page.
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
        .catch(() => undefined),
      api
        .documents<DocumentPage>('?view=recent', {}, signal)
        .then((page) => page.items.slice(0, 12))
        .catch(() => undefined),
    ]).then(([summary, expiring, recent]) => {
      if (!signal.aborted) setHome({ summary, expiring, recent });
    });
    return () => controller.abort();
  }, [revision, attempt]);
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
            <BlockError retry={retry} />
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
                      : folder.documentCount === 1
                        ? '1 documento'
                        : `${folder.documentCount} documentos`}
                  </small>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
      <div className="documents-home-columns">
        <section
          className="documents-home-recent"
          aria-labelledby="documents-home-recent"
        >
          <div className="documents-section-title">
            <h2 id="documents-home-recent">Subidos recientemente</h2>
            <Link to="/?view=recent">Ver todos</Link>
          </div>
          {!home ? (
            <Skeleton lines={4} />
          ) : !home.recent ? (
            <BlockError retry={retry} />
          ) : home.recent.length ? (
            groupByMonth(home.recent).map((group) => (
              <section
                key={group.label}
                className="documents-recent-month"
                aria-label={group.label}
              >
                <h3>{group.label}</h3>
                <ul className="documents-recent-list">
                  {group.items.map((item) => (
                    <RecentRow key={item.id} item={item} />
                  ))}
                </ul>
              </section>
            ))
          ) : (
            <p className="documents-muted">Todavía no hay documentos.</p>
          )}
        </section>
        <section
          className="documents-home-expiring"
          aria-labelledby="documents-home-expiring"
        >
          <div className="documents-section-title">
            <h2 id="documents-home-expiring">Próximos vencimientos</h2>
            <Link to="/?view=expiring">Ver todos</Link>
          </div>
          {!home ? (
            <Skeleton lines={3} />
          ) : !home.expiring ? (
            <BlockError retry={retry} />
          ) : home.expiring.length ? (
            <ul className="documents-home-list">
              {home.expiring.map((item) => (
                <li key={item.id}>
                  <Link to={`/view/${item.id}`} state={{ from: '/' }}>
                    {item.name}
                  </Link>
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
      </div>
    </div>
  );
}

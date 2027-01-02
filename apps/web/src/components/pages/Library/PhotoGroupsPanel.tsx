import { EmptyState } from '@photos/ui/EmptyState';
import type { PhotoGroupPage } from '@photos/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
import { photoGroupLabels } from './photoGroupLabels';
import styles from './SimilarPhotos.module.css';

export function PhotoGroupsPanel() {
  const [page, setPage] = useState<PhotoGroupPage>();
  const [error, setError] = useState('');
  const [request, setRequest] = useState<{ cursor?: string }>({});

  useEffect(() => {
    const active = new AbortController();
    void api.listPhotoGroups(request.cursor, active.signal).then(
      (value) => {
        if (active.signal.aborted) return;
        setPage((previous) => ({
          items:
            request.cursor && previous
              ? [...previous.items, ...value.items]
              : value.items,
          nextCursor: value.nextCursor,
        }));
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, [request]);

  return (
    <Panel className={styles.panel}>
      <h2>Similitudes y grupos</h2>
      <p>
        Abre una foto desde Fotografías y busca coincidencias en su información.
      </p>
      <ButtonLink variant="secondary" to="/library?kind=photo">
        Explorar fotografías
      </ButtonLink>
      <HelpLink
        article="organize"
        section="comparar-y-agrupar-fotos"
        topic="comparar fotos"
      />
      {!page && !error && <Feedback>Consultando grupos…</Feedback>}
      {page?.items.length === 0 && (
        <EmptyState title="Aún no has guardado grupos." />
      )}
      {!!page?.items.length && (
        <ul>
          {page.items.map((group) => {
            const representative = group.members.find(
              ({ id }) => id === group.representativeId,
            );
            const photo = representative ?? group.members[0];
            if (!photo) return null;
            return (
              <li key={group.id} className={styles.row}>
                <Link
                  to={`/library/${photo.id}?compare=1`}
                  state={{ galleryEntry: true }}
                >
                  {photoGroupLabels[group.kind]} ·{' '}
                  {photo.title ?? photo.originalName}
                </Link>
                <span>
                  {group.members.length} fotos
                  {!representative && ' · Elige representante'}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {error && (
        <Feedback error>
          {error}{' '}
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setError('');
              setRequest({ ...request });
            }}
          >
            Reintentar
          </Button>
        </Feedback>
      )}
      {page?.nextCursor && !error && (
        <Button
          type="button"
          variant="secondary"
          disabled={request.cursor === page.nextCursor}
          onClick={() => setRequest({ cursor: page.nextCursor ?? undefined })}
        >
          {request.cursor === page.nextCursor
            ? 'Cargando grupos…'
            : 'Ver más grupos'}
        </Button>
      )}
    </Panel>
  );
}

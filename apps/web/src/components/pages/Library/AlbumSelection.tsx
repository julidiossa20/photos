import type { Album, FolderReference } from '@photos/shared';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { CollectionPicker, rootDestination } from './CollectionPicker';
import styles from './LibraryPage.module.css';
import { OrganizationDialog } from './OrganizationDialog';
import {
  recentDestinations,
  rememberDestinations,
  useDestinationAccount,
} from './recentDestinations';
import { runReviewBatches } from './reviewSelection';

export function AlbumSelection({
  ids,
  onAdded,
  onBusy,
  mediaId,
  readOnly = false,
}: {
  ids: string[];
  onAdded?(message: string, added: string[], complete: boolean): void;
  onBusy?(busy: boolean): void;
  mediaId?: string;
  readOnly?: boolean;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [memberships, setMemberships] = useState<FolderReference[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [location, setLocation] = useState(rootDestination);
  const [creating, setCreating] = useState(false);
  const [revision, setRevision] = useState(0);
  const account = useDestinationAccount();
  const [recents, setRecents] = useState<Album[]>([]);
  const stop = useRef(false);
  useEffect(() => {
    if (readOnly) return;
    const request = new AbortController();
    void Promise.allSettled(
      recentDestinations(account, 'albums').map(({ id }) =>
        api.getAlbum(id, request.signal),
      ),
    ).then((results) => {
      if (!request.signal.aborted)
        setRecents(
          results.flatMap((result) =>
            result.status === 'fulfilled' ? [result.value] : [],
          ),
        );
    });
    return () => request.abort();
  }, [account, readOnly]);
  const membershipRequest = useRef<AbortController>(null);
  useEffect(() => {
    if (!mediaId) return;
    const request = new AbortController();
    membershipRequest.current = request;
    void api
      .mediaAlbumDetails(mediaId, request.signal)
      .then((result) => {
        if (!request.signal.aborted) setMemberships(result);
      })
      .catch((failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      });
    return () => request.abort();
  }, [mediaId]);

  async function add() {
    const signal = membershipRequest.current?.signal;
    const targetIds = [...ids];
    const targetAlbums = [...selected];
    setBusy(true);
    onBusy?.(true);
    stop.current = false;
    setError('');
    setNote('');
    setProgress(0);
    let completed = 0;
    let failed = false;
    try {
      await runReviewBatches(
        targetIds,
        () => stop.current || Boolean(signal?.aborted),
        async (batch) => {
          await api.addToAlbums(targetAlbums, batch);
          completed += batch.length;
          if (signal?.aborted) return;
          setProgress(completed);
        },
      );
      if (completed === targetIds.length) setSelected([]);
      const message = `${completed} ${completed === 1 ? 'archivo añadido' : 'archivos añadidos'} a ${targetAlbums.length} ${targetAlbums.length === 1 ? 'álbum' : 'álbumes'}.`;
      setNote(message);
    } catch (failure) {
      failed = true;
      if (signal?.aborted) return;
      setError(
        completed
          ? `Se añadieron ${completed} de ${targetIds.length} archivos. Puedes reintentar la selección. ${errorMessage(failure)}`
          : errorMessage(failure),
      );
    } finally {
      if (!signal?.aborted && completed) {
        rememberDestinations(
          account,
          'albums',
          targetAlbums.map((id) => ({ id })),
        );
        onAdded?.(
          `${completed} de ${targetIds.length} archivos añadidos.`,
          targetIds.slice(0, completed),
          !failed && completed === targetIds.length,
        );
      }
      if (mediaId && completed && !signal?.aborted) {
        try {
          const result = await api.mediaAlbumDetails(mediaId, signal);
          if (!signal?.aborted) setMemberships(result);
        } catch (failure) {
          if (!signal?.aborted) setError(errorMessage(failure));
        }
      }
      if (!signal?.aborted) setBusy(false);
      onBusy?.(false);
    }
  }
  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : current.length < 20
          ? [...current, id]
          : current,
    );
  }
  if (readOnly)
    return error ? (
      <Feedback error>{error}</Feedback>
    ) : memberships.length ? (
      <ul>
        {memberships.map(({ id, name }) => (
          <li key={id}>
            <Link to={`/library?album=${id}`}>{name}</Link>
          </li>
        ))}
      </ul>
    ) : null;
  return (
    <div className={styles.albumForm}>
      {memberships.length > 0 && (
        <div>
          <strong>En estos álbumes</strong>
          <ul>
            {memberships.map(({ id, name }) => (
              <li key={id}>
                <Link to={`/library?album=${id}`}>{name}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p>Añadir a un álbum puede ampliar quién ve las fotografías.</p>
      {recents.length > 0 && (
        <div className={styles.actions}>
          <strong>Álbumes recientes</strong>
          {recents.map(({ id, name }) => (
            <Button
              key={id}
              variant="secondary"
              disabled={busy || memberships.some((member) => member.id === id)}
              aria-pressed={selected.includes(id)}
              onClick={() => toggle(id)}
            >
              {name}
            </Button>
          ))}
        </div>
      )}
      <CollectionPicker
        disabled={busy}
        revision={revision}
        choice={{
          kind: 'album',
          selected,
          memberships: memberships.map(({ id }) => id),
          onBrowse: setLocation,
          onToggle: toggle,
        }}
      />
      {error && <Feedback error>{error}</Feedback>}
      {note && <Feedback>{note}</Feedback>}
      {busy && ids.length > 100 && (
        <>
          <Feedback>
            {progress} de {ids.length} archivos procesados.
          </Feedback>
          <Button
            variant="secondary"
            onClick={() => {
              stop.current = true;
            }}
          >
            Detener después de este lote
          </Button>
        </>
      )}
      <div className={styles.actions}>
        <Button
          type="button"
          disabled={busy || selected.length === 0}
          onClick={() => void add()}
        >
          {busy
            ? 'Añadiendo…'
            : selected.length
              ? `Añadir a ${selected.length} ${selected.length === 1 ? 'álbum' : 'álbumes'}`
              : 'Añadir a álbumes'}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy || selected.length >= 20}
          onClick={() => setCreating(true)}
        >
          Crear álbum
        </Button>
        <ButtonLink to="/library/albums" variant="subtle">
          Gestionar álbumes
        </ButtonLink>
      </div>
      {creating && (
        <OrganizationDialog
          operation={{ action: 'create', kind: 'album' }}
          initialFolder={location}
          onClose={() => setCreating(false)}
          onSaved={(message, created) => {
            setCreating(false);
            setNote(created ? 'Álbum creado y seleccionado.' : message);
            if (created) setSelected((current) => [...current, created.id]);
            setRevision((value) => value + 1);
          }}
        />
      )}
    </div>
  );
}

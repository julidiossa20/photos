import type { FolderReference } from '@photos/shared';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { CollectionPicker, rootDestination } from './CollectionPicker';
import styles from './LibraryPage.module.css';
import { OrganizationDialog } from './OrganizationDialog';

export function AlbumSelection({
  ids,
  onAdded,
  mediaId,
}: {
  ids: string[];
  onAdded?(message: string): void;
  mediaId?: string;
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
    setError('');
    setNote('');
    setProgress(0);
    let completed = 0;
    try {
      for (let start = 0; start < targetIds.length; start += 100) {
        const batch = targetIds.slice(start, start + 100);
        await api.addToAlbums(targetAlbums, batch);
        completed += batch.length;
        if (signal?.aborted) return;
        setProgress(completed);
      }
      setSelected([]);
      const message = `${completed} ${completed === 1 ? 'archivo añadido' : 'archivos añadidos'} a ${targetAlbums.length} ${targetAlbums.length === 1 ? 'álbum' : 'álbumes'}.`;
      setNote(message);
      onAdded?.(message);
    } catch (failure) {
      if (signal?.aborted) return;
      setError(
        completed
          ? `Se añadieron ${completed} de ${targetIds.length} archivos. Puedes reintentar la selección. ${errorMessage(failure)}`
          : errorMessage(failure),
      );
    } finally {
      if (mediaId && completed && !signal?.aborted) {
        try {
          const result = await api.mediaAlbumDetails(mediaId, signal);
          if (!signal?.aborted) setMemberships(result);
        } catch (failure) {
          if (!signal?.aborted) setError(errorMessage(failure));
        }
      }
      if (!signal?.aborted) setBusy(false);
    }
  }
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
      <CollectionPicker
        disabled={busy}
        revision={revision}
        choice={{
          kind: 'album',
          selected,
          memberships: memberships.map(({ id }) => id),
          onBrowse: setLocation,
          onToggle: (id) =>
            setSelected((current) =>
              current.includes(id)
                ? current.filter((value) => value !== id)
                : [...current, id],
            ),
        }}
      />
      {error && <Feedback error>{error}</Feedback>}
      {note && <Feedback>{note}</Feedback>}
      {busy && ids.length > 100 && (
        <Feedback>
          {progress} de {ids.length} archivos procesados.
        </Feedback>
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

import {
  type MediaItem,
  type PhotoGroupKind,
  type PhotoMatches,
  type PhotoReference,
  photoGroupKinds,
} from '@photos/shared';
import { useFormErrors } from '@photos/ui/useFormErrors';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
import { PhotoComparison } from './PhotoComparison';
import { photoGroupLabels } from './photoGroupLabels';
import styles from './SimilarPhotos.module.css';

export function SimilarPhotos({
  item,
  startOpen = false,
}: {
  item: MediaItem;
  startOpen?: boolean;
}) {
  const [attempt, setAttempt] = useState(startOpen ? 1 : 0);
  const [result, setResult] = useState<PhotoMatches>();
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const formErrors = useFormErrors();
  const [candidate, setCandidate] = useState<PhotoReference>();
  const [selected, setSelected] = useState<string[]>([]);
  const [kind, setKind] = useState<PhotoGroupKind>('similar');
  const [representative, setRepresentative] = useState(item.id);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const id = item.id;

  useEffect(() => {
    if (!attempt) return;
    const request = new AbortController();
    void api.getSimilarPhotos(id, request.signal).then(
      (value) => {
        if (request.signal.aborted) return;
        setResult(value);
        setRepresentative(value.group?.representativeId ?? id);
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [id, attempt]);

  function reload() {
    setError('');
    setResult(undefined);
    setSelected([]);
    setAttempt((value) => value + 1);
  }

  async function save(
    change: () => Promise<void>,
    message: string,
    form?: HTMLFormElement,
  ) {
    setBusy(true);
    setError('');
    setFeedback('');
    formErrors.clear();
    try {
      await change();
      setConfirmRemoval(false);
      setFeedback(message);
      reload();
    } catch (failure) {
      setError(formErrors.show(form ?? null, failure) ?? errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  const group = result?.group;
  const choices = group?.members ?? [
    item,
    ...(result?.items.filter((photo) => selected.includes(photo.id)) ?? []),
  ];
  const matches: (PhotoReference | PhotoMatches['items'][number])[] = group
    ? group.members.filter((photo) => photo.id !== id)
    : (result?.items ?? []);

  return (
    <Panel className={styles.panel}>
      <h2>Similitudes y grupos</h2>
      <HelpLink
        article="organize"
        section="comparar-y-agrupar-fotos"
        topic="comparar fotos"
      />
      {(!attempt || error) && (
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={reload}
        >
          {error ? 'Actualizar comparación' : 'Buscar fotos similares'}
        </Button>
      )}
      {feedback && <Feedback>{feedback}</Feedback>}
      {error && <Feedback error>{error}</Feedback>}
      {!!attempt && !result && !error && (
        <Feedback>Buscando coincidencias…</Feedback>
      )}
      {result &&
        !group &&
        (!result.available ? (
          <Feedback>
            La comparación visual requiere que la foto esté procesada.
          </Feedback>
        ) : !result.items.length ? (
          <Feedback>Sin coincidencias visuales.</Feedback>
        ) : null)}
      {group && (
        <p>
          <strong>{photoGroupLabels[group.kind]}</strong> ·{' '}
          {group.members.length} fotos disponibles
        </p>
      )}
      {!!matches.length && (
        <ul>
          {matches.map((photo) => {
            const name = photo.title ?? photo.originalName;
            return (
              <li key={photo.id} className={styles.row}>
                {'grouped' in photo && !photo.grouped ? (
                  <label>
                    <input
                      type="checkbox"
                      aria-label={`Incluir ${name} en el grupo`}
                      checked={selected.includes(photo.id)}
                      disabled={busy}
                      onChange={(event) => {
                        if (event.target.checked)
                          setSelected([...selected, photo.id]);
                        else {
                          setSelected(
                            selected.filter((value) => value !== photo.id),
                          );
                          if (representative === photo.id)
                            setRepresentative(id);
                        }
                      }}
                    />
                    {name}
                  </label>
                ) : (
                  <span>{name}</span>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setCandidate(photo)}
                  aria-label={`Comparar con ${name}`}
                >
                  Comparar
                </Button>
                {'possibleVersion' in photo && (
                  <small>
                    {[
                      photo.possibleVersion && 'Posible versión',
                      photo.possibleBurst && 'Posible ráfaga',
                      photo.grouped && 'Ya está en un grupo',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {(group || selected.length > 0) && (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            if (group)
              void save(
                () => api.changePhotoRepresentative(group.id, representative),
                'Representante guardada.',
                event.currentTarget,
              );
            else
              void save(
                () =>
                  api.createPhotoGroup({
                    kind,
                    representativeId: representative,
                    memberIds: [id, ...selected],
                  }),
                'Grupo guardado.',
                event.currentTarget,
              );
          }}
        >
          {!group && (
            <label>
              Tipo de grupo
              <select
                name="kind"
                value={kind}
                disabled={busy}
                onChange={(event) =>
                  setKind(event.target.value as PhotoGroupKind)
                }
              >
                {photoGroupKinds.map((value) => (
                  <option key={value} value={value}>
                    {photoGroupLabels[value]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Foto representativa
            <select
              name="representativeId"
              value={representative}
              disabled={busy}
              onChange={(event) => setRepresentative(event.target.value)}
            >
              {choices.map((photo) => (
                <option key={photo.id} value={photo.id}>
                  {photo.title ?? photo.originalName}
                  {photo.id === id ? ' (foto abierta)' : ''}
                </option>
              ))}
            </select>
          </label>
          {formErrors.summary}
          <Button
            type="submit"
            disabled={busy || group?.representativeId === representative}
          >
            {group ? 'Guardar representante' : 'Guardar grupo'}
          </Button>
        </form>
      )}
      {group &&
        (confirmRemoval ? (
          <>
            <p>Las fotos se conservan en tu biblioteca.</p>
            <Button
              type="button"
              disabled={busy}
              onClick={() =>
                void save(
                  () => api.removePhotoGroup(group.id),
                  'Grupo deshecho.',
                )
              }
            >
              Confirmar
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setConfirmRemoval(false)}
            >
              Cancelar
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => setConfirmRemoval(true)}
          >
            Deshacer grupo
          </Button>
        ))}
      {candidate && (
        <PhotoComparison
          key={candidate.id}
          reference={item}
          candidate={candidate}
          onClose={() => setCandidate(undefined)}
        />
      )}
    </Panel>
  );
}

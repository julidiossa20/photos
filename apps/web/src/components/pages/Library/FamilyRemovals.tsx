import { EmptyState } from '@photos/ui/EmptyState';
import { useFormErrors } from '@photos/ui/useFormErrors';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import { Icon } from '../../core/Icon';
import { Panel } from '../../core/Panel';
import { DestinationAudience } from './DestinationAudience';
import { FamilyPreview } from './FamilyPreview';
import styles from './LibraryUpload.module.css';

const decisions = [
  {
    id: 'partial',
    title: 'Retirar de algunas carpetas o álbumes',
    note: 'Elige las referencias que quieres retirar.',
  },
  {
    id: 'keep',
    title: 'Conservar la fotografía',
    note: 'Mantén el original y sus referencias.',
  },
  {
    id: 'trash',
    title: 'Mover a Papelera',
    note: 'Retira todas las referencias y mueve el original.',
  },
  {
    id: 'reject',
    title: 'Rechazar la solicitud',
    note: 'Devuelve la visibilidad que permiten las carpetas actuales.',
  },
] as const;
const displayDate = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
function RemovalPreview({ item }: { item: Removal }) {
  return item.kind ? (
    <FamilyPreview
      title={item.title}
      kind={item.kind}
      thumbnail={api.familyPreview('removals', item.id, 'thumbnail')}
      preview={api.familyPreview('removals', item.id, item.kind)}
      source={{ collection: 'removals', id: item.id }}
    />
  ) : (
    <p className={styles.previewUnavailable}>Vista previa no disponible</p>
  );
}

type Removal = Awaited<ReturnType<typeof api.familyRemovals>>[number];

export function FamilyRemovals({
  onReviewed,
}: {
  onReviewed(): Promise<void>;
}) {
  const [items, setItems] = useState<Removal[]>();
  const [selected, setSelected] = useState<Removal>();
  const [error, setError] = useState('');
  useEffect(() => {
    const active = new AbortController();
    void api.familyRemovals(active.signal).then(
      (value) => {
        if (!active.signal.aborted) setItems(value);
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, []);
  return (
    <Panel>
      <h3>Eliminaciones pendientes</h3>
      {error && <Feedback error>{error}</Feedback>}
      {!items && !error && <Feedback>Buscando solicitudes…</Feedback>}
      {items?.length === 0 && (
        <EmptyState title="No hay eliminaciones pendientes." />
      )}
      <ul className={styles.photoCards}>
        {items?.map((item) => (
          <li key={item.id}>
            <RemovalPreview item={item} />
            <strong>{item.title}</strong>
            <time dateTime={item.requestedAt}>
              {displayDate.format(new Date(item.requestedAt))}
            </time>
            <span>{item.requester ?? 'Cuenta familiar'}</span>
            <Button variant="secondary" onClick={() => setSelected(item)}>
              Revisar solicitud
            </Button>
          </li>
        ))}
      </ul>
      {selected && (
        <RemovalDecision
          item={selected}
          onClose={() => setSelected(undefined)}
          onSaved={async () => {
            setItems(await api.familyRemovals());
            setSelected(undefined);
            await onReviewed();
          }}
        />
      )}
    </Panel>
  );
}

function RemovalDecision({
  item,
  onClose,
  onSaved,
}: {
  item: Removal;
  onClose(): void;
  onSaved(): Promise<void>;
}) {
  const [refs, setRefs] =
    useState<Awaited<ReturnType<typeof api.removalReferences>>>();
  const [tree, setTree] =
    useState<Awaited<ReturnType<typeof api.familyTree>>>();
  const [decision, setDecision] = useState<(typeof decisions)[number]['id']>();
  const [folders, setFolders] = useState<string[]>([]);
  const [albums, setAlbums] = useState<string[]>([]);
  const [destinations, setDestinations] = useState<string[]>([]);
  const [final, setFinal] = useState<'unorganized' | 'rehome' | 'trash'>();
  const [keepHidden, setKeepHidden] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const formErrors = useFormErrors();
  useEffect(() => {
    const active = new AbortController();
    void Promise.all([
      api.removalReferences(item.id, active.signal),
      api.familyTree(active.signal),
    ]).then(
      ([references, structure]) => {
        if (!active.signal.aborted) {
          setRefs(references);
          setTree(structure);
        }
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, [item.id]);
  function path(folder: string | null): string {
    const parts: string[] = [];
    let cursor = folder;
    while (cursor && parts.length < 13) {
      const match = tree?.folders.find(({ id }) => id === cursor);
      if (!match) break;
      parts.unshift(match.name);
      cursor = match.parentId;
    }
    return parts.join(' / ');
  }
  const references = [
    ...(refs?.folders ?? []).map((ref) => ({
      ...ref,
      kind: 'folder' as const,
    })),
    ...(refs?.albums ?? []).map((ref) => ({ ...ref, kind: 'albums' as const })),
  ];
  const checked = (id: string, type: 'folder' | 'albums') =>
    (type === 'folder' ? folders : albums).includes(id);
  const allSelected =
    decision === 'partial' &&
    references.length > 0 &&
    references.every(({ id, kind }) => checked(id, kind));
  const trash = decision === 'trash' || (allSelected && final === 'trash');
  const removed = references.filter(
    ({ id, kind }) => trash || (decision === 'partial' && checked(id, kind)),
  );
  const remaining = references.filter((ref) => !removed.includes(ref));
  const newDestinations =
    tree?.folders.filter(({ id }) => destinations.includes(id)) ?? [];
  const rehome =
    decision === 'partial' && !trash && (!allSelected || final === 'rehome');
  function toggle(values: string[], id: string) {
    return values.includes(id)
      ? values.filter((value) => value !== id)
      : [...values, id];
  }
  async function save(form: HTMLFormElement) {
    setBusy(true);
    setError('');
    formErrors.clear();
    try {
      await api.resolveRemoval(item.id, {
        action: trash ? 'trash' : decision === 'reject' ? 'reject' : 'resolve',
        folders: removed
          .filter(({ kind }) => kind === 'folder')
          .map(({ id }) => id),
        albums: removed
          .filter(({ kind }) => kind === 'albums')
          .map(({ id }) => id),
        rehome: rehome ? destinations : [],
        keepHidden: decision !== 'reject' && keepHidden,
      });
      await onSaved();
    } catch (failure) {
      setError(formErrors.show(form, failure) ?? errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  function display(ref: (typeof references)[number]) {
    return [path(ref.folderId), ref.name].filter(Boolean).join(' / ');
  }
  return (
    <Dialog
      wide
      title="Resolver solicitud de eliminación"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className={styles.removalIdentity}>
        <RemovalPreview item={item} />
        <div>
          <h3>{item.title}</h3>
          <p>Solicitó {item.requester ?? 'una cuenta familiar'}</p>
          <time dateTime={item.requestedAt}>
            {displayDate.format(new Date(item.requestedAt))}
          </time>
          <p>
            {item.hidden
              ? 'Oculta para quien la solicitó'
              : 'Visible según sus permisos'}
          </p>
          <p>
            {refs ? references.length : item.referenceCount} referencias{' '}
            {refs ? 'actuales' : 'al solicitar la eliminación'}
          </p>
        </div>
      </div>
      {error && <Feedback error>{error}</Feedback>}
      {!refs && !error && <Feedback>Cargando referencias…</Feedback>}
      {refs && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save(event.currentTarget);
          }}
        >
          <fieldset className={styles.sourceCards} disabled={busy}>
            <legend>Elige una decisión</legend>
            {decisions.map(({ id, title, note }) => (
              <label key={id} className={styles.decisionCard}>
                <input
                  type="radio"
                  name="decision"
                  checked={decision === id}
                  onChange={() => {
                    setDecision(id);
                    setConfirm(false);
                  }}
                />
                <strong>{title}</strong>
                <span>{note}</span>
              </label>
            ))}
          </fieldset>
          {decision === 'partial' && (
            <>
              <fieldset className={styles.referenceChoices} disabled={busy}>
                <legend>Referencias que quieres retirar</legend>
                {references.map((ref) => (
                  <label key={ref.id} className={styles.checkLine}>
                    <input
                      type="checkbox"
                      checked={checked(ref.id, ref.kind)}
                      onChange={() => {
                        if (ref.kind === 'folder')
                          setFolders(toggle(folders, ref.id));
                        else setAlbums(toggle(albums, ref.id));
                        setFinal(undefined);
                        setConfirm(false);
                      }}
                    />
                    <Icon name={ref.kind} />
                    {display(ref)}
                  </label>
                ))}
                {!references.length && <p>No quedan referencias.</p>}
              </fieldset>
              {allSelected && (
                <fieldset className={styles.referenceChoices}>
                  <legend>El original se quedará sin referencias</legend>
                  {(
                    [
                      ['unorganized', 'Conservar sin organizar'],
                      ['rehome', 'Reubicar en otras carpetas'],
                      ['trash', 'Mover a Papelera'],
                    ] as const
                  ).map(([id, title]) => (
                    <label className={styles.checkLine} key={id}>
                      <input
                        type="radio"
                        name="final"
                        checked={final === id}
                        onChange={() => {
                          setFinal(id);
                          setConfirm(false);
                        }}
                      />
                      {title}
                    </label>
                  ))}
                </fieldset>
              )}
              {rehome && (
                <fieldset disabled={busy} className={styles.referenceChoices}>
                  <legend>
                    Nuevas carpetas {allSelected ? '' : '(opcional)'}
                  </legend>
                  {tree?.folders
                    .filter(({ parentId }) => parentId === null)
                    .map(({ id, name }) => (
                      <label key={id} className={styles.checkLine}>
                        <input
                          type="checkbox"
                          checked={destinations.includes(id)}
                          onChange={() =>
                            setDestinations(toggle(destinations, id))
                          }
                        />
                        <Icon name="folder" />
                        {name}
                      </label>
                    ))}
                </fieldset>
              )}
            </>
          )}
          {decision && decision !== 'reject' && !trash && (
            <label className={styles.checkLine}>
              <input
                type="checkbox"
                checked={keepHidden}
                onChange={(event) => setKeepHidden(event.currentTarget.checked)}
              />
              Mantener oculta para quien la solicitó
            </label>
          )}
          {decision && (
            <section className={styles.report}>
              <h3>Antes de confirmar</h3>
              <p>
                Se retiran:{' '}
                {removed.map(display).join(', ') || 'ninguna referencia'}.
              </p>
              <p>
                Permanecen:{' '}
                {remaining.map(display).join(', ') || 'ninguna referencia'}.
              </p>
              {rehome && newDestinations.length > 0 && (
                <p>
                  Nuevos destinos:{' '}
                  {newDestinations.map(({ name }) => name).join(', ')}.
                </p>
              )}
              <p>
                {trash
                  ? 'El original quedará en Papelera.'
                  : 'El original quedará en la biblioteca.'}
              </p>
              <p>
                {trash
                  ? 'El recuerdo dejará de estar disponible para la familia.'
                  : 'Las personas con acceso a las carpetas que permanezcan o se añadan podrán consultarlo según sus permisos.'}
              </p>
              <p>
                {trash || (decision !== 'reject' && keepHidden)
                  ? 'Quien lo solicitó dejará de verlo en la galería.'
                  : 'Quien lo solicitó podrá verlo si conserva acceso a algún destino.'}
              </p>
              {!trash && (
                <DestinationAudience
                  folders={[
                    ...remaining
                      .filter(({ kind }) => kind === 'folder')
                      .map(({ id }) => id),
                    ...(rehome ? destinations : []),
                  ]}
                  albums={remaining
                    .filter(({ kind }) => kind === 'albums')
                    .map(({ id }) => id)}
                />
              )}
              {trash && (
                <label className={styles.checkLine}>
                  <input
                    type="checkbox"
                    checked={confirm}
                    onChange={(event) =>
                      setConfirm(event.currentTarget.checked)
                    }
                  />
                  Confirmo que quiero retirar todas las referencias y mover el
                  original a Papelera.
                </label>
              )}
            </section>
          )}
          {formErrors.summary}
          <div className={styles.removalFooter}>
            <Button
              type="submit"
              variant={trash ? 'danger' : undefined}
              disabled={
                busy ||
                !decision ||
                (decision === 'partial' && removed.length === 0) ||
                (allSelected && !final) ||
                (allSelected && final === 'rehome' && !destinations.length) ||
                (trash && !confirm)
              }
            >
              {trash ? 'Mover a Papelera' : 'Confirmar decisión'}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

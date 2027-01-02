import type { DocumentFolder, DocumentItem } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { FieldHelp } from '@photos/ui/FieldHelp';
import { FieldError } from '@photos/ui/FormField';
import { type FormEvent, useState } from 'react';
import { api, json } from '../../../api';
import { selectionLimit } from './DocumentGroups';

type Batch = 'move' | 'archive' | 'unarchive' | 'trash' | 'organized' | 'tag';
const titles: Record<Batch, string> = {
  move: 'Mover documentos',
  archive: 'Archivar documentos',
  unarchive: 'Desarchivar documentos',
  trash: 'Enviar a Papelera',
  organized: 'Marcar como organizados',
  tag: 'Añadir etiquetas',
};
const archivable = ['library', 'recent', 'favorites', 'expiring', 'archive'];

export function parseTags(value: string) {
  return [
    ...new Set(
      value
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ];
}

/**
 * Actions for the documents selected in selection mode. Only loaded documents
 * can be selected, and every batch runs in one server transaction.
 */
export function SelectionBar({
  selected,
  setSelected,
  items,
  view,
  admin,
  folders,
  busy,
  error,
  mutate,
}: {
  selected: string[];
  setSelected: (update: (current: string[]) => string[]) => void;
  items: DocumentItem[];
  view: string;
  admin: boolean;
  folders: DocumentFolder[];
  busy: boolean;
  error: string;
  mutate: (work: () => Promise<unknown>, feedback: string) => Promise<boolean>;
}) {
  const [batch, setBatch] = useState<Batch>();
  const [tagError, setTagError] = useState('');
  const selectable = items.filter((item) => item.canOrganize);
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!batch) return;
    const data = new FormData(event.currentTarget);
    let changes: Record<string, unknown>;
    if (batch === 'tag') {
      const tags = parseTags(String(data.get('tags') ?? ''));
      if (
        !tags.length ||
        tags.length > 30 ||
        tags.some((tag) => tag.length > 80)
      ) {
        setTagError(
          'Escribe entre 1 y 30 etiquetas separadas por comas, de hasta 80 caracteres.',
        );
        return;
      }
      changes = { addTags: tags };
    } else if (batch === 'move') changes = { folderId: data.get('folderId') };
    else if (batch === 'organized') changes = { organization: 'organized' };
    else changes = { action: batch };
    setTagError('');
    void mutate(
      () => api.documents('/batch', json('PATCH', { ids: selected, changes })),
      'Selección actualizada.',
    ).then((done) => {
      if (done) {
        setBatch(undefined);
        setSelected(() => []);
      }
    });
  }
  const count = selected.length;
  return (
    <>
      <section className="documents-selection" aria-label="Selección">
        <strong>
          {count === 1 ? '1 seleccionado' : `${count} seleccionados`}
        </strong>
        <small>
          Solo se seleccionan documentos ya cargados en pantalla (máximo{' '}
          {selectionLimit}).
        </small>
        <div className="documents-actions">
          <Button
            variant="subtle"
            disabled={!selectable.length || count >= selectionLimit}
            onClick={() =>
              setSelected((current) =>
                [
                  ...current,
                  ...selectable
                    .map(({ id }) => id)
                    .filter((id) => !current.includes(id)),
                ].slice(0, selectionLimit),
              )
            }
          >
            Seleccionar cargados
          </Button>
          {count > 0 && (
            <>
              <Button variant="secondary" onClick={() => setBatch('move')}>
                Mover
              </Button>
              <Button variant="secondary" onClick={() => setBatch('tag')}>
                Etiquetar
              </Button>
              {archivable.includes(view) && (
                <Button
                  variant="secondary"
                  onClick={() =>
                    setBatch(view === 'archive' ? 'unarchive' : 'archive')
                  }
                >
                  {view === 'archive' ? 'Desarchivar' : 'Archivar'}
                </Button>
              )}
              {items.some(
                (item) =>
                  selected.includes(item.id) &&
                  item.organization !== 'organized',
              ) && (
                <Button
                  variant="secondary"
                  onClick={() => setBatch('organized')}
                >
                  Marcar como organizados
                </Button>
              )}
              {admin && (
                <Button variant="danger" onClick={() => setBatch('trash')}>
                  Enviar a Papelera
                </Button>
              )}
              <Button variant="subtle" onClick={() => setSelected(() => [])}>
                Quitar selección
              </Button>
            </>
          )}
        </div>
      </section>
      {batch && (
        <Dialog title={titles[batch]} onClose={() => setBatch(undefined)}>
          <form className="documents-form" onSubmit={apply}>
            {batch === 'move' ? (
              <>
                <label>
                  Destino
                  <select name="folderId" required defaultValue="">
                    <option value="">Selecciona una carpeta</option>
                    {folders
                      .filter((folder) => folder.canOrganize)
                      .map((folder) => (
                        <option value={folder.id} key={folder.id}>
                          {folder.name}
                        </option>
                      ))}
                  </select>
                </label>
                <p>
                  Los anexos viajan con su documento principal y no se pueden
                  mover por separado.
                </p>
              </>
            ) : batch === 'tag' ? (
              <>
                <label>
                  Etiquetas
                  <input
                    name="tags"
                    required
                    maxLength={2500}
                    placeholder="impuestos, 2024"
                    aria-invalid={tagError ? true : undefined}
                    aria-describedby={tagError ? 'batch-tags-error' : undefined}
                  />
                </label>
                {tagError && (
                  <FieldError id="batch-tags-error">{tagError}</FieldError>
                )}
                <FieldHelp
                  label="etiquetas"
                  text="Separa las etiquetas con comas. Se añaden a las que ya tiene cada documento; ninguna se borra."
                />
              </>
            ) : batch === 'organized' ? (
              <p>
                Los {count} documentos seleccionados saldrán de la bandeja de
                entrada. Su carpeta y sus datos no cambian.
              </p>
            ) : batch === 'trash' ? (
              <p>
                Enviarás {count} documentos a Papelera. Puedes recuperarlos
                desde allí.
              </p>
            ) : (
              <p>La selección contiene {count} documentos.</p>
            )}
            {error && <Feedback error>{error}</Feedback>}
            <Button
              disabled={busy}
              variant={batch === 'trash' ? 'danger' : undefined}
            >
              {titles[batch]}
            </Button>
          </form>
        </Dialog>
      )}
    </>
  );
}

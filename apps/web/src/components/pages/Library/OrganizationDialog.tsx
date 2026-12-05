import { ApiError } from '@photos/api-client';
import type { OrganizationEntry } from '@photos/shared';
import { type FormEvent, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import {
  CollectionPicker,
  type FolderDestination,
  rootDestination,
} from './CollectionPicker';
import styles from './LibraryPage.module.css';

type OrganizationTarget = Pick<
  OrganizationEntry,
  'id' | 'kind' | 'name' | 'description' | 'path' | 'albumCount' | 'folderCount'
>;
export type OrganizationAction =
  | { action: 'create'; kind: OrganizationEntry['kind'] }
  | { action: 'edit' | 'remove'; item: OrganizationTarget }
  | { action: 'move'; items: OrganizationTarget[] };

export function OrganizationDialog({
  operation,
  initialFolder = rootDestination,
  onClose,
  onSaved,
}: {
  operation: OrganizationAction;
  initialFolder?: FolderDestination;
  onClose(): void;
  onSaved(
    message: string,
    created?: { id: string; folderId: string | null },
  ): void;
}) {
  const [destination, setDestination] = useState<FolderDestination>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [choosingLocation, setChoosingLocation] = useState(false);
  const [hasNewContents, setHasNewContents] = useState(false);
  const item = 'item' in operation ? operation.item : undefined;
  const kind = operation.action === 'create' ? operation.kind : item?.kind;
  const label = kind === 'folder' ? 'carpeta' : 'álbum';
  const form = operation.action === 'create' || operation.action === 'edit';
  const hasContents =
    item?.kind === 'folder' &&
    (item.albumCount > 0 || item.folderCount > 0 || hasNewContents);
  const needsDestination =
    operation.action === 'move' ||
    (operation.action === 'remove' && hasContents);
  const title =
    operation.action === 'move'
      ? 'Mover selección'
      : `${{ create: 'Crear', edit: 'Editar', remove: 'Eliminar' }[operation.action]} ${label}`;

  async function save(fields?: FormData) {
    setBusy(true);
    setError('');
    try {
      if (operation.action === 'move') {
        if (!destination) return;
        await api.moveOrganization({
          folderId: destination.id,
          items: operation.items.map(({ id, kind }) => ({ id, kind })),
        });
        onSaved('Selección movida.');
      } else if (operation.action === 'remove') {
        if (operation.item.kind === 'folder')
          await api.removeFolder(operation.item.id, destination?.id);
        else await api.removeAlbum(operation.item.id);
        onSaved(
          operation.item.kind === 'folder'
            ? 'Carpeta eliminada.'
            : 'Álbum eliminado.',
        );
      } else if (fields) {
        const data = {
          name: String(fields.get('name') ?? ''),
          description: String(fields.get('description') ?? '').trim() || null,
        };
        if (operation.action === 'create') {
          const input = {
            ...data,
            folderId: (destination ?? initialFolder).id,
          };
          const created =
            operation.kind === 'folder'
              ? await api.createFolder(input)
              : await api.createAlbum(input);
          onSaved(
            operation.kind === 'folder' ? 'Carpeta creada.' : 'Álbum creado.',
            { id: created.id, folderId: input.folderId },
          );
          return;
        } else if (operation.action === 'edit') {
          if (operation.item.kind === 'folder')
            await api.updateFolder(operation.item.id, data);
          else await api.updateAlbum(operation.item.id, data);
        }
        onSaved('Cambios guardados.');
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'FOLDER_NOT_EMPTY')
        setHasNewContents(true);
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(new FormData(event.currentTarget));
  }

  return (
    <Dialog
      title={title}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {form ? (
        <div className={styles.albumForm}>
          {operation.action === 'create' && (
            <div>
              <p>Ubicación: {(destination ?? initialFolder).label}</p>
              <Button
                type="button"
                variant="subtle"
                disabled={busy}
                aria-expanded={choosingLocation}
                onClick={() => setChoosingLocation(!choosingLocation)}
              >
                Cambiar ubicación
              </Button>
              {choosingLocation && (
                <CollectionPicker
                  disabled={busy}
                  choice={{
                    kind: 'folder',
                    excluded: [],
                    destination,
                    onChoose: (value) => {
                      setDestination(value);
                      setChoosingLocation(false);
                    },
                  }}
                />
              )}
            </div>
          )}
          <form className={styles.albumForm} onSubmit={submit}>
            <label>
              Nombre{' '}
              <input
                name="name"
                required
                maxLength={120}
                defaultValue={item?.name}
              />
            </label>
            <label>
              Descripción{' '}
              <textarea
                name="description"
                rows={3}
                maxLength={2048}
                defaultValue={item?.description ?? ''}
              />
            </label>
            {error && <Feedback error>{error}</Feedback>}
            <div className={styles.actions}>
              <Button type="submit" disabled={busy}>
                {operation.action === 'create' ? title : 'Guardar'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={onClose}
              >
                Cancelar
              </Button>
            </div>
          </form>
        </div>
      ) : (
        <div className={styles.albumForm}>
          {operation.action === 'move' && (
            <ul>
              {operation.items.map(({ kind, id, name, path }) => (
                <li key={`${kind}:${id}`}>
                  {name} ·{' '}
                  {['Álbumes', ...path.map((folder) => folder.name)].join(
                    ' / ',
                  )}
                </li>
              ))}
            </ul>
          )}
          {operation.action === 'remove' && (
            <p>
              {hasContents
                ? `Elige adónde mover el contenido de «${item?.name}» antes de eliminar la carpeta.`
                : `Se eliminará «${item?.name}». Las fotos y los vídeos quedarán en la biblioteca.`}
            </p>
          )}
          {needsDestination && (
            <CollectionPicker
              disabled={busy}
              choice={{
                kind: 'folder',
                excluded:
                  operation.action === 'move'
                    ? operation.items
                        .filter(({ kind }) => kind === 'folder')
                        .map(({ id }) => id)
                    : item
                      ? [item.id]
                      : [],
                destination,
                onChoose: setDestination,
              }}
            />
          )}
          {error && <Feedback error>{error}</Feedback>}
          <div className={styles.actions}>
            <Button
              type="button"
              variant={operation.action === 'remove' ? 'danger' : undefined}
              disabled={busy || (needsDestination && !destination)}
              onClick={() => void save()}
            >
              {operation.action === 'move' ? 'Mover aquí' : title}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={onClose}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

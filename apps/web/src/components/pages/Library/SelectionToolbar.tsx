import {
  type MediaUpdate,
  type MediaView,
  metadataSelectionLimit,
  type ReviewState,
} from '@photos/shared';
import { useState } from 'react';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { IconButton } from '../../core/IconButton';
import { AlbumSelection } from './AlbumSelection';
import { BulkMetadataDialog } from './BulkMetadataDialog';
import styles from './LibraryPage.module.css';

export function SelectionToolbar({
  ids,
  view,
  busy,
  onClose,
  onDownload,
  onChange,
  onAdded,
  onMetadataChanged,
  onUnlink,
  onCover,
  onReview,
  onSelectResults,
}: {
  ids: string[];
  view: MediaView;
  busy: boolean;
  onClose(): void;
  onDownload?(): void;
  onChange(changes: MediaUpdate): void;
  onAdded(message: string): void;
  onMetadataChanged(ids: string[]): void;
  onReview?(state: ReviewState): void;
  onSelectResults?(): void;
  onUnlink?(): void;
  onCover?(): void;
}) {
  const [dialog, setDialog] = useState<'album' | 'trash'>();
  const [metadataIds, setMetadataIds] = useState<string[]>();
  return (
    <section
      className={styles.selectionToolbar}
      aria-label="Acciones de selección"
    >
      <IconButton
        icon="close"
        label="Cerrar selección"
        disabled={busy}
        onClick={onClose}
      />
      <strong aria-live="polite">
        {ids.length} {ids.length === 1 ? 'seleccionado' : 'seleccionados'}
      </strong>
      {onSelectResults && (
        <Button variant="subtle" disabled={busy} onClick={onSelectResults}>
          Seleccionar resultados
        </Button>
      )}
      {ids.length > 0 && (
        <>
          {onReview && (
            <>
              <Button disabled={busy} onClick={() => onReview('reviewed')}>
                Marcar como revisados
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => onReview('deferred')}
              >
                Omitir por ahora
              </Button>
              <Button
                variant="subtle"
                disabled={busy}
                onClick={() => onReview('pending')}
              >
                Volver a pendientes
              </Button>
            </>
          )}
          {view === 'trash' ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => onChange({ trashed: false })}
            >
              Restaurar selección
            </Button>
          ) : (
            <>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setDialog('album')}
              >
                Añadir al álbum
              </Button>
              <Button
                variant="secondary"
                disabled={busy || ids.length > metadataSelectionLimit}
                onClick={() => setMetadataIds([...ids])}
              >
                Editar información
              </Button>
              {ids.length > metadataSelectionLimit && (
                <p>
                  Selecciona hasta {metadataSelectionLimit} archivos para editar
                  su información.
                </p>
              )}
              <Button
                variant="subtle"
                disabled={busy}
                onClick={() => onChange({ favorite: view !== 'favorites' })}
              >
                {view === 'favorites'
                  ? 'Quitar de favoritos'
                  : 'Marcar favoritos'}
              </Button>
              <Button
                variant="subtle"
                disabled={busy}
                onClick={() => onChange({ archived: view !== 'archive' })}
              >
                {view === 'archive' ? 'Desarchivar' : 'Archivar'}
              </Button>
              <Button
                variant="subtle"
                disabled={busy}
                onClick={() => setDialog('trash')}
              >
                Mover a papelera
              </Button>
            </>
          )}
          {onDownload && (
            <Button variant="subtle" disabled={busy} onClick={onDownload}>
              Descargar
            </Button>
          )}
          {onUnlink && (
            <Button variant="subtle" disabled={busy} onClick={onUnlink}>
              Retirar del álbum
            </Button>
          )}
          {onCover && (
            <Button variant="subtle" disabled={busy} onClick={onCover}>
              Usar como portada
            </Button>
          )}
        </>
      )}
      {dialog === 'album' && (
        <Dialog title="Añadir al álbum" onClose={() => setDialog(undefined)}>
          <AlbumSelection
            ids={ids}
            onAdded={(message) => {
              setDialog(undefined);
              onAdded(message);
            }}
          />
        </Dialog>
      )}
      {metadataIds && (
        <BulkMetadataDialog
          ids={metadataIds}
          onClose={() => setMetadataIds(undefined)}
          onApplied={onMetadataChanged}
        />
      )}
      {dialog === 'trash' && (
        <Dialog title="Mover a papelera" onClose={() => setDialog(undefined)}>
          <p>Podrás restaurar estos archivos desde Papelera.</p>
          <div className={styles.actions}>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setDialog(undefined)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                setDialog(undefined);
                onChange({ trashed: true });
              }}
            >
              Mover a papelera
            </Button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

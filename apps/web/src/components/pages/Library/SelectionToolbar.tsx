import {
  type MediaUpdate,
  type MediaView,
  metadataSelectionLimit,
  reviewLimit,
  type ReviewState,
} from '@photos/shared';
import { OperationProgress } from '@photos/ui/OperationProgress';
import { useState } from 'react';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { IconButton } from '../../core/IconButton';
import { AlbumSelection } from './AlbumSelection';
import { BulkMetadataDialog } from './BulkMetadataDialog';
import styles from './LibraryPage.module.css';

export function SelectionToolbar({
  ids,
  albumOnly = false,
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
  onSelectLoaded,
  batchProgress,
  onStopBatch,
}: {
  ids: string[];
  albumOnly?: boolean;
  view: MediaView;
  busy: boolean;
  onClose(): void;
  onDownload?(): void;
  onChange(changes: MediaUpdate): void;
  onAdded(message: string, ids: string[]): void;
  onMetadataChanged(ids: string[]): void;
  onReview?(state: ReviewState): void;
  onSelectResults?(): void;
  onSelectLoaded?(): void;
  batchProgress?: { done: number; total: number };
  onStopBatch?(): void;
  onUnlink?(): void;
  onCover?(): void;
}) {
  const [dialog, setDialog] = useState<'album' | 'trash'>();
  const [metadataIds, setMetadataIds] = useState<string[]>();
  const [tagsOnly, setTagsOnly] = useState(false);
  const [albumBusy, setAlbumBusy] = useState(false);
  const protectedLimit = onReview ? reviewLimit : metadataSelectionLimit;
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
          Seleccionar todos los resultados
        </Button>
      )}
      {onSelectLoaded && (
        <Button variant="subtle" disabled={busy} onClick={onSelectLoaded}>
          Seleccionar archivos cargados
        </Button>
      )}
      {batchProgress && (
        <>
          <OperationProgress
            operation={{
              id: 'batch',
              name: 'Cambios en la selección',
              icon: 'edit',
              status: 'running',
              detail: `${batchProgress.done} de ${batchProgress.total} archivos procesados.`,
              completedItems: batchProgress.done,
              totalItems: batchProgress.total,
            }}
          />
          <Button variant="secondary" onClick={onStopBatch}>
            Detener después de este lote
          </Button>
        </>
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
          {!albumOnly &&
            (view === 'trash' ? (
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
                  disabled={busy || ids.length > protectedLimit}
                  onClick={() => {
                    setTagsOnly(false);
                    setMetadataIds([...ids]);
                  }}
                >
                  Editar información
                </Button>
                {onReview && ids.length > protectedLimit && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      setTagsOnly(true);
                      setMetadataIds([...ids]);
                    }}
                  >
                    Asignar etiquetas
                  </Button>
                )}
                {ids.length > protectedLimit && (
                  <p>
                    Selecciona hasta {protectedLimit} archivos para editar su
                    información o moverlos.
                  </p>
                )}
                <Button
                  variant="subtle"
                  disabled={
                    busy || Boolean(onReview && ids.length > protectedLimit)
                  }
                  onClick={() => onChange({ favorite: view !== 'favorites' })}
                >
                  {view === 'favorites'
                    ? 'Quitar de favoritos'
                    : 'Marcar favoritos'}
                </Button>
                <Button
                  variant="subtle"
                  disabled={
                    busy || Boolean(onReview && ids.length > protectedLimit)
                  }
                  onClick={() => onChange({ archived: view !== 'archive' })}
                >
                  {view === 'archive' ? 'Desarchivar' : 'Archivar'}
                </Button>
                <Button
                  variant="subtle"
                  disabled={
                    busy || Boolean(onReview && ids.length > protectedLimit)
                  }
                  onClick={() => setDialog('trash')}
                >
                  Mover a papelera
                </Button>
              </>
            ))}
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
        <Dialog
          title="Añadir al álbum"
          onClose={() => {
            if (!albumBusy) setDialog(undefined);
          }}
        >
          <AlbumSelection
            ids={ids}
            onBusy={setAlbumBusy}
            onAdded={(message, added, complete) => {
              if (complete) setDialog(undefined);
              onAdded(message, added);
            }}
          />
        </Dialog>
      )}
      {metadataIds && (
        <BulkMetadataDialog
          ids={metadataIds}
          tagsOnly={tagsOnly}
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

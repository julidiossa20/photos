import type { NativeFile, TransferSource } from '@photos/native';
import {
  isNative,
  nativeErrorCode,
  PhotosFiles,
  PhotosTransfer,
} from '@photos/native';
import {
  actionError,
  TransfersPanel,
  transferRequests,
  useTransferQueue,
} from '@photos/native/panels';
import { useEffect, useRef, useState } from 'react';
import { canManageLibrary } from '../../../services/api';
import { discardLegacyPendingUploads } from '../../../services/legacy-pending-uploads';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';
import styles from './LibraryUpload.module.css';

/** Android: files go to the native queue, which keeps sending them in the background. */
export function NativeLibraryUpload({
  onImported,
}: {
  onImported?: () => void;
}) {
  const manage = canManageLibrary();
  const queue = useTransferQueue('media');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [legacy, setLegacy] = useState(0);
  const completed = useRef<number>(undefined);

  useEffect(() => {
    void discardLegacyPendingUploads().then(setLegacy, () => undefined);
  }, []);

  const done = queue.summary.done;
  useEffect(() => {
    if (!queue.loaded) return;
    if (completed.current !== undefined && done > completed.current)
      onImported?.();
    completed.current = done;
  }, [done, queue.loaded, onImported]);

  async function enqueue(
    pick: () => Promise<NativeFile[]>,
    source: TransferSource,
  ) {
    setBusy(true);
    setError('');
    try {
      const files = (await pick()).filter((file) =>
        /^(image|video)\//.test(file.mimeType),
      );
      if (!files.length) return;
      await PhotosTransfer.enqueue({
        items: transferRequests(files, 'media', source),
      });
      await queue.reload();
    } catch (failure) {
      setError(
        actionError(
          nativeErrorCode(failure),
          'No se pudieron añadir los archivos a la cola.',
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  if (!isNative()) return null;

  return (
    <Panel className={styles.panel}>
      <div className={styles.form}>
        <h2>Subir archivos</h2>
        <p>
          {manage
            ? 'Los archivos se envían en segundo plano, aunque cierres la aplicación.'
            : 'Los archivos se envían en segundo plano y la administración los revisará antes de publicarlos.'}
        </p>
        {legacy > 0 && (
          <Feedback>
            Photos usa ahora una cola nueva que continúa en segundo plano.{' '}
            {legacy === 1
              ? 'Había 1 archivo pendiente de la versión anterior: vuelve a seleccionarlo.'
              : `Había ${legacy} archivos pendientes de la versión anterior: vuelve a seleccionarlos.`}
          </Feedback>
        )}
        {error && <Feedback error>{error}</Feedback>}
        <div className={styles.actions}>
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              void enqueue(
                async () =>
                  (
                    await PhotosFiles.pickMedia({
                      multiple: true,
                      types: 'all',
                    })
                  ).files,
                'manual',
              )
            }
          >
            Elegir fotos y vídeos
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() =>
              void enqueue(
                async () => [(await PhotosFiles.capturePhoto()).file],
                'capture',
              )
            }
          >
            Hacer foto
          </Button>
        </div>
      </div>
      <TransfersPanel target="media" />
    </Panel>
  );
}

import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { Icon } from '@photos/ui/Icon';
import { formatBytes } from '@photos/ui/OperationProgress';
import { useEffect, useState } from 'react';
import { isNative, on } from '../plugins/core';
import { type NativeFile, PhotosFiles } from '../plugins/photosFiles';
import { PhotosTransfer, type TransferTarget } from '../plugins/photosTransfer';
import styles from './Panels.module.css';
import {
  isMediaFile,
  suggestedTarget,
  transferRequests,
} from './transferState';

/**
 * Receives files shared from other Android apps and asks where to keep them.
 * Mount once in each application shell; it renders nothing until a share arrives.
 */
export function ShareTargetSheet({
  onQueued,
}: {
  /** Called after enqueueing, e.g. to show the transfers of that target. */
  onQueued?(target: TransferTarget, count: number): void;
} = {}) {
  const [files, setFiles] = useState<NativeFile[]>([]);
  const [target, setTarget] = useState<TransferTarget>('media');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isNative()) return;
    const receive = (incoming: NativeFile[]) => {
      if (!incoming.length) return;
      setFiles(incoming);
      setTarget(suggestedTarget(incoming));
      setError('');
    };
    PhotosFiles.getSharedFiles().then(
      ({ files: pending }) => receive(pending),
      () => undefined,
    );
    return on<{ files: NativeFile[] }>(PhotosFiles, 'sharedFiles', (data) =>
      receive(data.files),
    );
  }, []);

  if (!files.length) return null;

  const mediaAllowed = files.every(isMediaFile);
  const total = files.reduce((sum, file) => sum + file.size, 0);

  async function save() {
    setBusy(true);
    setError('');
    try {
      await PhotosTransfer.enqueue({
        items: transferRequests(files, target, 'share'),
      });
      onQueued?.(target, files.length);
      setFiles([]);
    } catch {
      setError('No se pudieron añadir los archivos a la cola.');
    } finally {
      setBusy(false);
    }
  }

  const option = (
    value: TransferTarget,
    label: string,
    hint: string,
    disabled = false,
  ) => (
    <button
      type="button"
      className={styles.choice}
      aria-pressed={target === value}
      disabled={disabled}
      onClick={() => setTarget(value)}
    >
      <Icon name={value === 'media' ? 'photos' : 'document'} />
      <span>
        {label}
        <small>{hint}</small>
      </span>
    </button>
  );

  return (
    <Dialog title="¿Dónde guardar?" sheet onClose={() => setFiles([])}>
      <div className={styles.stack}>
        <p className={styles.facts}>
          {files.length === 1 ? files[0]?.name : `${files.length} archivos`} ·{' '}
          {formatBytes(total)}
        </p>
        <div className={styles.choices}>
          {option(
            'media',
            'Photos',
            mediaAllowed
              ? 'Fotos y vídeos de tu biblioteca.'
              : 'Solo admite fotos y vídeos.',
            !mediaAllowed,
          )}
          {option(
            'document',
            'Documentos',
            'Se guardan en la bandeja de entrada de Documentos.',
          )}
        </div>
        {error && <Feedback error>{error}</Feedback>}
        <div className={styles.row}>
          <Button disabled={busy} onClick={() => void save()}>
            Guardar
          </Button>
          <Button variant="secondary" onClick={() => setFiles([])}>
            Cancelar
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

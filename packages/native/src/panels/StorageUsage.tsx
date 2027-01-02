import { Button } from '@photos/ui/Button';
import { Card } from '@photos/ui/Card';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { Feedback } from '@photos/ui/Feedback';
import { formatBytes } from '@photos/ui/OperationProgress';
import { useEffect, useState } from 'react';
import { isNative } from '../plugins/core';
import {
  PhotosDevice,
  type StorageUsage as Usage,
} from '../plugins/photosDevice';
import styles from './Panels.module.css';

/** Space used by the app on the phone and a safe cache cleanup. */
export function StorageUsage() {
  const [usage, setUsage] = useState<Usage>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirming, setConfirming] = useState(false);

  async function load() {
    try {
      setUsage(await PhotosDevice.getStorageUsage());
    } catch {
      setError('No se pudo leer el espacio usado.');
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: load once on mount
  useEffect(() => {
    if (isNative()) void load();
  }, []);

  if (!isNative()) return null;

  return (
    <Card
      title="Almacenamiento en el teléfono"
      description="Limpiar la caché no borra tus originales, tu sesión ni las cargas pendientes."
    >
      <div className={styles.stack}>
        {error && <Feedback error>{error}</Feedback>}
        {notice && <Feedback>{notice}</Feedback>}
        {usage && (
          <dl className={styles.counts}>
            <div>
              <dt>Caché</dt>
              <dd>{formatBytes(usage.cacheBytes)}</dd>
            </div>
            <div>
              <dt>Temporales</dt>
              <dd>{formatBytes(usage.tempBytes)}</dd>
            </div>
            <div>
              <dt>Cargas pendientes</dt>
              <dd>{formatBytes(usage.pendingBytes)}</dd>
            </div>
          </dl>
        )}
        <div className={styles.row}>
          <Button variant="secondary" onClick={() => setConfirming(true)}>
            Limpiar caché
          </Button>
        </div>
      </div>
      {confirming && (
        <ConfirmDialog
          title="Limpiar caché"
          message="Se borrarán las miniaturas y los archivos temporales. Tus fotos, documentos, la sesión y las cargas pendientes se conservan."
          confirmLabel="Limpiar"
          onConfirm={async () => {
            await PhotosDevice.clearCache();
            setNotice('Caché limpiada.');
            await load();
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </Card>
  );
}

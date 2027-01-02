import { useCallback, useEffect, useRef, useState } from 'react';
import { isNative, on } from '../plugins/core';
import { type NetworkStatus, PhotosDevice } from '../plugins/photosDevice';
import {
  PhotosTransfer,
  type TransferItem,
  type TransferProgress,
  type TransferTarget,
} from '../plugins/photosTransfer';
import { stableEta, summarizeQueue } from './transferState';

/** Live view of the native transfer queue, optionally limited to one target. */
export function useTransferQueue(target?: TransferTarget) {
  const [items, setItems] = useState<TransferItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [network, setNetwork] = useState<NetworkStatus>();
  const [speed, setSpeed] = useState<number>();
  const speeds = useRef<number[]>([]);

  const reload = useCallback(async () => {
    if (!isNative()) return;
    try {
      const { items: current } = await PhotosTransfer.list();
      setItems(current);
      setError('');
    } catch {
      setError('No se pudo leer la cola de cargas del teléfono.');
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!isNative()) {
      setLoaded(true);
      return;
    }
    void reload();
    void PhotosDevice.getNetwork().then(setNetwork, () => undefined);
    const stopChanged = on(PhotosTransfer, 'transferChanged', () => {
      void reload();
    });
    const stopProgress = on<TransferProgress>(
      PhotosTransfer,
      'transferProgress',
      (progress) => {
        if (progress.speedBps > 0) {
          speeds.current = [...speeds.current, progress.speedBps].slice(-5);
          setSpeed(progress.speedBps);
        }
        setItems((current) =>
          current.map((item) =>
            item.id === progress.id
              ? {
                  ...item,
                  bytesSent: progress.bytesSent,
                  size: progress.size || item.size,
                  status: progress.status,
                }
              : item,
          ),
        );
      },
    );
    const stopNetwork = on<NetworkStatus>(
      PhotosDevice,
      'networkChange',
      setNetwork,
    );
    const visible = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      stopChanged();
      stopProgress();
      stopNetwork();
      document.removeEventListener('visibilitychange', visible);
    };
  }, [reload]);

  const visibleItems = target
    ? items.filter((item) => item.target === target)
    : items;
  // Connected through mobile data while items wait: they are waiting for Wi-Fi.
  const wifiOnly = Boolean(network?.connected && network.type === 'cellular');
  const summary = summarizeQueue(visibleItems, { wifiOnly });
  const uploading = summary.phase === 'uploading';
  if (!uploading && speeds.current.length) speeds.current = [];
  const eta = uploading
    ? stableEta(speeds.current, summary.bytes - summary.bytesSent)
    : undefined;

  async function run(action: () => Promise<void>, failure: string) {
    try {
      setError('');
      await action();
    } catch {
      setError(failure);
    } finally {
      await reload();
    }
  }

  return {
    items: visibleItems,
    loaded,
    error,
    summary,
    wifiOnly,
    speed: uploading ? speed : undefined,
    eta,
    reload,
    pause: () =>
      run(() => PhotosTransfer.pause(), 'No se pudo pausar la cola.'),
    resume: () =>
      run(() => PhotosTransfer.resume(), 'No se pudo reanudar la cola.'),
    retry: (id?: string) =>
      run(
        () => PhotosTransfer.retry(id ? { id } : {}),
        'No se pudo reintentar.',
      ),
    cancel: (id: string) =>
      run(() => PhotosTransfer.cancel({ id }), 'No se pudo cancelar la carga.'),
    clearFinished: () =>
      run(() => PhotosTransfer.clearFinished(), 'No se pudo limpiar la lista.'),
  };
}
